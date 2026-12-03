const { Schema, model } = require('mongoose');
const s = new Schema({
  key: { type: String, required: true, unique: true, match: /^[a-zA-Z0-9_.-]{1,64}$/ },
  value: Schema.Types.Mixed,
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
module.exports = model('Setting', s);
