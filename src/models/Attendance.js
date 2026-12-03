const { Schema, model } = require('mongoose');
const { ATTENDANCE_STATUS } = require('../config/constants');

const s = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: Date, required: true },
  status: { type: String, enum: ATTENDANCE_STATUS, required: true },
  markedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  remarks: { type: String, trim: true, maxlength: 500 },
  leave: { type: Schema.Types.ObjectId, ref: 'LeaveApplication' }, // set when derived from a leave
}, { timestamps: true });

s.index({ student: 1, date: 1 }, { unique: true }); // no duplicates per student/day
s.index({ leave: 1 }, { sparse: true });
module.exports = model('Attendance', s);
