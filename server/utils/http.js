/**
 * Logs the real error server-side and returns a generic message to the client,
 * so database and stack details never leak in responses.
 */
function serverError(res, err, publicMessage = 'Something went wrong. Please try again.') {
  console.error(err);
  return res.status(500).json({ message: publicMessage });
}

module.exports = { serverError };
