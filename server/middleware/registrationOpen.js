'use strict';
const { getSetting } = require('../utils/settings');
const { ApiError } = require('../utils/response');
// Lets the super admin pause new sign-ups (platform setting `registration_open`). Existing users are unaffected.
module.exports = async (req, res, next) => {
  try { if ((await getSetting('registration_open', true)) === false) throw new ApiError(503, 'REGISTRATION_CLOSED', 'New registrations are temporarily closed. Please try again later.'); next(); } catch (e) { next(e); }
};
