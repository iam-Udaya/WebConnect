/**
 * Viewer-specific message serialization and cursor pagination for history.
 */
const { isId, sameId } = require('./validate');

const PAGE_DEFAULT = 50;
const PAGE_MAX = 100;

/**
 * JSON for one viewer. `starredBy` (who bookmarked what) is private and never sent;
 * the viewer only learns whether *they* starred it.
 */
function presentMessage(doc, viewerId) {
  if (!doc) return doc;
  const json = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  json.starred = (doc.starredBy || []).some((id) => sameId(id, viewerId));
  delete json.starredBy;
  return json;
}

const presentMessages = (docs, viewerId) => docs.map((d) => presentMessage(d, viewerId));

/** Parses ?before=<messageId>&limit=<n>. */
function parsePage(query = {}) {
  const { before } = query;
  if (before !== undefined && !isId(before)) return { error: 'Invalid cursor' };
  let limit = query.limit === undefined ? PAGE_DEFAULT : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1) return { error: 'Invalid limit' };
  limit = Math.min(limit, PAGE_MAX);
  return { before, limit };
}

/**
 * The newest `limit` top-level messages matching `filter` that are older than
 * `before`, returned oldest -> newest (display order). Thread replies are excluded:
 * they live in their thread, not the main feed.
 */
async function loadHistoryPage(Model, filter, page, populate) {
  const query = { ...filter, parentMessage: null };
  if (page.before) query._id = { $lt: page.before };
  const docs = await Model.find(query).populate(populate).sort({ _id: -1 }).limit(page.limit);
  return docs.reverse();
}

module.exports = { presentMessage, presentMessages, parsePage, loadHistoryPage, PAGE_DEFAULT, PAGE_MAX };
