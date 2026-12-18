// Slot labels represent kitchen wall time in India.
function slotOpen(label, dayOffset, now = Date.now()) {
  if (dayOffset > 0) return true;
  if (dayOffset !== 0) return false;
  const match = String(label || '').replace(/^\d{4}-\d{2}-\d{2}T/, '').match(/(?:^|T|[^0-9])([0-9]{1,2})(?::([0-9]{2}))?(?::[0-9]{2})?\s*(AM|PM)?(?![0-9])/i);
  if (!match) return false;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  if (hour > 23 || minute > 59 || (match[3] && (hour < 1 || hour > 12))) return false;
  if (match[3]) hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0);
  const ist = new Date(now + 330 * 60000);
  return hour * 60 + minute >= ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

module.exports = { slotOpen };
