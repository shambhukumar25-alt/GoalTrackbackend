const { z, id } = require('./common');

exports.listAssigned = {
  query: z.object({ role: z.enum(['student', 'mentor']) }),
};

exports.person = {
  params: z.object({ id }),
};
