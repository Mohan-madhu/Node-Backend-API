const express = require('express');
const router = express.Router();
const { poolConnect } = require('../../config/db_harry_clinton');

// Connect pool once when this module loads
poolConnect
  .then(() => console.log('✓ HARRY_CLINTON database pool connected'))
  .catch(err => console.error('✗ HARRY_CLINTON database pool connection failed:', err));

router.use('/Auth', require('./Auth'));
router.use('/Users', require('./User'));
router.use('/Roles', require('./Roles'));
router.use('/User-Roles', require('./UserRoles'));
router.use('/Running-Bar', require('./RunningBar'));
router.use('/Running-Bar-Items', require('./RunningBarItems'));
router.use('/Menu-Category', require('./MenuCategory'));
router.use('/Menu-Sub-Category', require('./MenuSubCategory'));
router.use('/Appointment-Date-Slots', require('./HC_F_Appointments/AppointmentDateSlots'));
router.use('/Appointment-Slot-Blocks', require('./HC_F_Appointments/AppointmentSlotBlocks'));
router.use('/Appointment-Time-Slots', require('./HC_F_Appointments/AppointmentTimeSlots'));
router.use('/Custom-Appointments', require('./HC_F_Appointments/CustomAppointments'));
router.use('/Profiles', require('./B_Customer_Management/Profiles'));
router.use('/Addresses', require('./B_Customer_Management/Addresses'));
router.use('/FileUpload', require('./FileUpload'));
router.use('/Mail', require('./Mail'));

module.exports = router;
  