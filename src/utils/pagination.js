exports.parsePage = (q = {}) => {
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 20, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
};
exports.pageMeta = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
