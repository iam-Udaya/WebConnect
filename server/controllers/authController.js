const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { serverError } = require('../utils/http');
const Upload = require('../models/Upload');
const { avatarUrlFor, AVATAR_NAME_RE } = require('../utils/files');
const {
  isValidUsername,
  isValidEmail,
  isValidNewPassword,
  PASSWORD_MIN,
  PASSWORD_MAX_BYTES,
} = require('../utils/validate');
const {
  createSession,
  rotateSession,
  revokeSession,
  revokeAllSessions,
  sessionIdFromRefresh,
  authenticateAccessToken,
} = require('../utils/tokens');
const { setRefreshCookie, clearRefreshCookie, readRefreshCookie } = require('../utils/cookies');
const { disconnectSession, disconnectUser, refreshSocketUser } = require('../socket/socketHandler');

// Compared against when the account does not exist, so "unknown user" and
// "wrong password" take the same time and cannot be told apart.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-not-a-real-password', 10);

const INVALID_CREDENTIALS = 'Invalid email/username or password.';
const USERNAME_RULES = 'Username must be 3-32 characters: letters, numbers, dot, dash or underscore.';
const PASSWORD_RULES = `Password must be ${PASSWORD_MIN}-${PASSWORD_MAX_BYTES} characters long.`;

const publicUser = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  avatar: user.avatar,
});

const isDuplicateKeyError = (err) => err && err.code === 11000;

/** Starts a login session: refresh token in an httpOnly cookie, access token in the body. */
async function sendNewSession(req, res, user, status) {
  const { accessToken, refreshToken } = await createSession(user, req);
  setRefreshCookie(res, refreshToken);
  // `token` is kept as an alias of `accessToken` for older clients.
  res.status(status).json({ ...publicUser(user), accessToken, token: accessToken });
}

// @desc  Register a new user
// @route POST /api/auth/register
const registerUser = async (req, res) => {
  try {
    const { username, email, password } = req.body || {};

    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'All fields are required' });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    // Passwords are used exactly as typed (no trimming): spaces are significant.
    const cleanPassword = password;

    if (!isValidUsername(cleanUsername)) return res.status(400).json({ message: USERNAME_RULES });
    if (!isValidEmail(cleanEmail)) return res.status(400).json({ message: 'Please enter a valid email address.' });
    if (!isValidNewPassword(cleanPassword)) return res.status(400).json({ message: PASSWORD_RULES });

    const [existingEmail, existingUsername] = await Promise.all([
      User.exists({ email: cleanEmail }),
      User.exists({ usernameLower: cleanUsername.toLowerCase() }),
    ]);
    if (existingEmail) {
      return res.status(400).json({ message: 'An account with this email already exists.' });
    }
    if (existingUsername) {
      return res.status(400).json({ message: 'Username is already taken. Please choose another.' });
    }

    let user;
    try {
      user = await User.create({ username: cleanUsername, email: cleanEmail, password: cleanPassword });
    } catch (err) {
      // Two concurrent registrations for the same name/email: the unique index wins.
      if (isDuplicateKeyError(err)) {
        return res.status(400).json({ message: 'Username or email is already registered.' });
      }
      throw err;
    }

    await sendNewSession(req, res, user, 201);
  } catch (error) {
    return serverError(res, error, 'Registration failed. Please try again.');
  }
};

// @desc  Login user (supports Email or Username)
// @route POST /api/auth/login
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password.trim()) {
      return res.status(400).json({ message: 'Email/Username and password are required' });
    }

    const identifier = email.trim().toLowerCase();

    // Exact matches only: user input never becomes a RegExp.
    const user = await User.findOne({
      $or: [{ email: identifier }, { usernameLower: identifier }],
    });

    const hash = user ? user.password : DUMMY_HASH;
    let isMatch = await bcrypt.compare(password, hash);
    // Accounts created before passwords stopped being trimmed were stored trimmed.
    if (!isMatch && password.trim() !== password) {
      isMatch = await bcrypt.compare(password.trim(), hash);
    }
    if (!user || !isMatch) {
      return res.status(401).json({ message: INVALID_CREDENTIALS });
    }

    await sendNewSession(req, res, user, 200);
  } catch (error) {
    return serverError(res, error, 'Login failed. Please try again.');
  }
};

// @desc  Exchange the refresh cookie for a new access token (and rotate the cookie)
// @route POST /api/auth/refresh
const refreshSession = async (req, res) => {
  try {
    const raw = readRefreshCookie(req);
    if (!raw) return res.status(401).json({ message: 'Not signed in' });

    const result = await rotateSession(raw);
    if (!result.ok) {
      clearRefreshCookie(res);
      if (result.reason === 'reuse') {
        // Possible token theft: end every live connection of that session too.
        disconnectSession(req.app.get('io'), result.sessionId, 'session_revoked');
      }
      return res.status(401).json({ message: 'Session expired. Please sign in again.' });
    }

    if (result.refreshToken) setRefreshCookie(res, result.refreshToken);
    res.json({ ...publicUser(result.user), accessToken: result.accessToken, token: result.accessToken });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Log out this device: revokes its session, so its tokens stop working at once
// @route POST /api/auth/logout
const logoutUser = async (req, res) => {
  try {
    const sessionIds = new Set();
    const fromCookie = sessionIdFromRefresh(readRefreshCookie(req));
    if (fromCookie) sessionIds.add(fromCookie);

    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      const auth = await authenticateAccessToken(header.slice(7));
      if (auth) sessionIds.add(String(auth.session._id));
    }

    const io = req.app.get('io');
    for (const sid of sessionIds) {
      await revokeSession(sid, 'logout');
      disconnectSession(io, sid, 'logged_out');
    }
    clearRefreshCookie(res);
    res.json({ success: true });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Log out every device of the current user
// @route POST /api/auth/logout-all
const logoutAllDevices = async (req, res) => {
  try {
    await revokeAllSessions(req.user._id);
    disconnectUser(req.app.get('io'), req.user._id, 'logged_out');
    clearRefreshCookie(res);
    res.json({ success: true });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Get current user
// @route GET /api/auth/me
const getMe = async (req, res) => {
  res.json(publicUser(req.user));
};

// @desc  Get all registered users (excluding current user)
// @route GET /api/auth/users
// Emails are deliberately NOT returned: other users' addresses are private.
const getUsers = async (req, res) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id } })
      .select('username avatar createdAt')
      .sort({ username: 1 });
    res.json(users);
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Update user profile (username, avatar)
// @route PUT /api/auth/profile
const updateProfile = async (req, res) => {
  try {
    const { username, avatar } = req.body || {};
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (username !== undefined) {
      if (typeof username !== 'string') return res.status(400).json({ message: USERNAME_RULES });
      const cleanUsername = username.trim();
      if (cleanUsername !== user.username) {
        if (!isValidUsername(cleanUsername)) return res.status(400).json({ message: USERNAME_RULES });
        const taken = await User.exists({
          _id: { $ne: user._id },
          usernameLower: cleanUsername.toLowerCase(),
        });
        if (taken) {
          return res.status(400).json({ message: 'Username is already taken.' });
        }
        user.username = cleanUsername;
      }
    }

    if (avatar !== undefined) {
      if (typeof avatar !== 'string') return res.status(400).json({ message: 'Invalid avatar' });
      if (avatar === '') {
        user.avatar = '';
      } else if (avatar !== user.avatar) {
        // Only an avatar this user uploaded here: no external URLs (tracking pixels).
        const storedName = avatar.split('/').pop();
        const owned =
          AVATAR_NAME_RE.test(storedName) &&
          avatar === avatarUrlFor(storedName) &&
          (await Upload.exists({ storedName, owner: user._id, kind: 'avatar', deletedAt: null }));
        if (!owned) return res.status(400).json({ message: 'Please upload the avatar image first.' });
        user.avatar = avatar;
      }
    }

    try {
      await user.save();
    } catch (err) {
      if (isDuplicateKeyError(err)) return res.status(400).json({ message: 'Username is already taken.' });
      throw err;
    }

    // Live sockets keep a snapshot of the user: update it so new messages carry the new name.
    refreshSocketUser(req.app.get('io'), user);

    res.json(publicUser(user));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Upload avatar image
// @route POST /api/auth/avatar
const uploadAvatar = async (req, res) => {
  try {
    // Verified image, random name; becomes the avatar only after PUT /profile.
    res.status(201).json({ avatarUrl: avatarUrlFor(req.upload.storedName) });
  } catch (error) {
    return serverError(res, error);
  }
};

module.exports = {
  registerUser,
  loginUser,
  refreshSession,
  logoutUser,
  logoutAllDevices,
  getMe,
  getUsers,
  updateProfile,
  uploadAvatar,
};
