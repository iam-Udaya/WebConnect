const jwt = require('jsonwebtoken');
const User = require('../models/User');

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

// @desc  Register a new user
// @route POST /api/auth/register
const registerUser = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    const cleanUsername = username ? username.trim() : '';
    const cleanEmail = email ? email.trim().toLowerCase() : '';
    const cleanPassword = password ? password.trim() : '';

    if (!cleanUsername || !cleanEmail || !cleanPassword) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    if (cleanUsername.length < 3) {
      return res.status(400).json({ message: 'Username must be at least 3 characters long' });
    }

    if (cleanPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    // Check existing email or username
    const existingEmail = await User.findOne({ email: cleanEmail });
    if (existingEmail) {
      return res.status(400).json({ message: 'An account with this email already exists.' });
    }

    const existingUsername = await User.findOne({
      username: new RegExp(`^${cleanUsername}$`, 'i'),
    });
    if (existingUsername) {
      return res.status(400).json({ message: 'Username is already taken. Please choose another.' });
    }

    const user = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      password: cleanPassword,
    });

    const token = generateToken(user._id);

    res.status(201).json({
      _id: user._id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      token,
    });
  } catch (error) {
    res.status(500).json({ message: error.message || 'Server registration error' });
  }
};

// @desc  Login user (supports Email or Username)
// @route POST /api/auth/login
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    const loginIdentifier = email ? email.trim() : '';
    const cleanPassword = password ? password.trim() : '';

    if (!loginIdentifier || !cleanPassword) {
      return res.status(400).json({ message: 'Email/Username and password are required' });
    }

    // Search by email (lowercased) OR username (case-insensitive)
    const user = await User.findOne({
      $or: [
        { email: loginIdentifier.toLowerCase() },
        { username: new RegExp(`^${loginIdentifier}$`, 'i') },
      ],
    });

    if (!user) {
      return res.status(401).json({ message: 'User not found with this email or username' });
    }

    const isMatch = await user.matchPassword(cleanPassword);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect password. Please try again.' });
    }

    const token = generateToken(user._id);

    res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      token,
    });
  } catch (error) {
    res.status(500).json({ message: error.message || 'Server authentication error' });
  }
};

// @desc  Get current user
// @route GET /api/auth/me
const getMe = async (req, res) => {
  res.json({
    _id: req.user._id,
    username: req.user.username,
    email: req.user.email,
    avatar: req.user.avatar,
  });
};

// @desc  Get all registered users (excluding current user)
// @route GET /api/auth/users
const getUsers = async (req, res) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id } })
      .select('username email avatar createdAt')
      .sort({ username: 1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Update user profile (username, avatar)
// @route PUT /api/auth/profile
const updateProfile = async (req, res) => {
  try {
    const { username, avatar } = req.body;
    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Update username if provided and different
    if (username && username.trim() !== user.username) {
      const cleanUsername = username.trim();
      if (cleanUsername.length < 3) {
        return res.status(400).json({ message: 'Username must be at least 3 characters long' });
      }
      const existingUsername = await User.findOne({
        _id: { $ne: user._id },
        username: new RegExp(`^${cleanUsername}$`, 'i'),
      });
      if (existingUsername) {
        return res.status(400).json({ message: 'Username is already taken.' });
      }
      user.username = cleanUsername;
    }

    // Update avatar if provided
    if (typeof avatar === 'string') {
      user.avatar = avatar;
    }

    await user.save();

    res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Upload avatar image
// @route POST /api/auth/avatar
const uploadAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const host = req.get('host');
    const protocol = req.protocol;
    const avatarUrl = `${protocol}://${host}/uploads/${req.file.filename}`;

    res.json({ avatarUrl });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = { registerUser, loginUser, getMe, getUsers, updateProfile, uploadAvatar };

