// India has a fixed UTC+05:30 offset. Use UTC calendar operations after shifting
// so the booking API and mobile app agree regardless of server time zone.
function firstMilkDate(now = Date.now()) {
    const ist = new Date(now + 330 * 60000);
    const beforeCutoff = ist.getUTCHours() * 60 + ist.getUTCMinutes() < 21 * 60 + 30;
    ist.setUTCDate(ist.getUTCDate() + (beforeCutoff ? 1 : 2));
    return ist.toISOString().slice(0, 10);
}

module.exports = { firstMilkDate };
