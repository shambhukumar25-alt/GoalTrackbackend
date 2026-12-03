const { Schema, model } = require('mongoose');
const { RATING_TYPES } = require('../config/constants');

const s = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  ratedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  ratingType: { type: String, enum: RATING_TYPES, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  feedback: { type: String, trim: true, maxlength: 3000 },
  date: { type: Date, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

s.index({ student: 1, ratedBy: 1, ratingType: 1, date: 1 }, { unique: true });
s.index({ student: 1, date: -1 });
module.exports = model('Rating', s);
