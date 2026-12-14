// const { OAuth2Client } = require('google-auth-library');
// const env = require('../config/env');
// const User = require('../models/User');
// const ApiError = require('../utils/ApiError');
// const { audit } = require('./audit.service');

// const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
// const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

// exports.assertAllowedDomain = (email) => {
//   const parts = String(email || '').split('@');
//   const domain = parts.length === 2 ? parts[1]?.toLowerCase() : undefined;
//   if (domain !== env.ALLOWED_EMAIL_DOMAIN.toLowerCase()) {
//     throw new ApiError(403, 'Unauthorized email domain');
//   }
// };

/** Full verification of a Google ID token. Returns the verified payload. */
// exports.verifyGoogleToken = async (idToken) => {
//   let payload;
//   try {
//     const ticket = await client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID }); // signature, aud, exp
//     payload = ticket.getPayload();
//   } catch {
//     throw new ApiError(401, 'Invalid Google token');
//   }
//   if (!payload || !payload.sub) throw new ApiError(401, 'Invalid Google token');
//   if (payload.aud !== env.GOOGLE_CLIENT_ID) throw new ApiError(401, 'Invalid token audience');
//   if (!ISSUERS.includes(payload.iss)) throw new ApiError(401, 'Invalid token issuer');
//   if (!payload.exp || payload.exp * 1000 < Date.now()) throw new ApiError(401, 'Token expired');
//   if (payload.email_verified !== true) throw new ApiError(403, 'Google email is not verified');
//   const email = String(payload.email || '').toLowerCase();
//   exports.assertAllowedDomain(email);
  // Optional org-membership proof: Workspace accounts carry the `hd` (hosted domain) claim.
//   if (env.REQUIRE_HOSTED_DOMAIN && String(payload.hd || '').toLowerCase() !== env.ALLOWED_EMAIL_DOMAIN.toLowerCase()) {
//     throw new ApiError(403, 'Account is not part of the organization Google Workspace');
//   }
//   return { sub: payload.sub, email, name: payload.name, picture: payload.picture };
// };

/**
 * Resolve the registered user for a verified Google identity.
 * 1. match on Google `sub` (stable id);
 * 2. else, first login of an admin-pre-registered user: bind `sub` to the user with that exact email
 *    (only if that user has no Google id yet).
 * Unregistered / inactive users are rejected. Nothing from the client decides role or status.
//  */
// exports.loginWithGoogle = async (idToken) => {
//   const g = await exports.verifyGoogleToken(idToken);

//   let user = await User.findOne({ googleId: g.sub });
//   if (!user) {
//     const pre = await User.findOne({ email: g.email });
//     if (!pre) throw new ApiError(403, 'Your account is not registered. Please contact an administrator.');
//     if (pre.googleId && pre.googleId !== g.sub) throw new ApiError(403, 'This email is linked to a different Google account');
//     pre.googleId = g.sub;
//     user = pre;
//     await audit({ user: pre, action: 'GOOGLE_ACCOUNT_LINKED', entityType: 'User', entityId: pre._id, newValue: { email: pre.email } });
//   }
//   if (user.status !== 'active') throw new ApiError(403, 'Your account is inactive. Please contact an administrator.');

//   user.lastLogin = new Date();
//   if (g.picture) user.profilePhoto = g.picture;
//   await user.save();
//   return user;
// };


// exports.loginWithGoogle = async (idToken) => {
//   const g = await exports.verifyGoogleToken(idToken);

//   let user = await User.findOne({ googleId: g.sub });

//   if (!user) {
//     user = await User.findOne({ email: g.email });

//     if (user) {
//       if (user.googleId && user.googleId !== g.sub) {
//         throw new ApiError(403, 'This email is linked to a different Google account');
//       }
//       user.googleId = g.sub;
//     } else {
//       user = await User.create({
//         googleId: g.sub,
//         name: g.name || g.email.split('@')[0],
//         email: g.email,
//         profilePhoto: g.picture || '',
//         role: 'student',
//         status: 'active',
//       });
//     }
//   }

//   if (user.status !== 'active') {
//     throw new ApiError(403, 'Your account is inactive.');
//   }

//   user.lastLogin = new Date();
//   if (g.picture) user.profilePhoto = g.picture;

//   await user.save();
//   return user;
// };


const { OAuth2Client } = require('google-auth-library');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { audit } = require('./audit.service');

const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

/** Verify genuine Google ID token and return verified user details. */
exports.verifyGoogleToken = async (idToken) => {
  let payload;

  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: env.GOOGLE_CLIENT_ID,
    });

    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, 'Invalid Google token');
  }

  if (!payload || !payload.sub) {
    throw new ApiError(401, 'Invalid Google token');
  }

  if (payload.aud !== env.GOOGLE_CLIENT_ID) {
    throw new ApiError(401, 'Invalid token audience');
  }

  if (!ISSUERS.includes(payload.iss)) {
    throw new ApiError(401, 'Invalid token issuer');
  }

  if (!payload.exp || payload.exp * 1000 < Date.now()) {
    throw new ApiError(401, 'Token expired');
  }

  if (payload.email_verified !== true) {
    throw new ApiError(403, 'Google email is not verified');
  }

  const email = String(payload.email || '').toLowerCase();

  return {
    sub: payload.sub,
    email,
    name: payload.name,
    picture: payload.picture,
  };
};

/**
 * Login with Google.
 * If the user does not exist, create a new student account.
 */
exports.loginWithGoogle = async (idToken) => {
  const g = await exports.verifyGoogleToken(idToken);

  let user = await User.findOne({ googleId: g.sub });

  if (!user) {
    user = await User.findOne({ email: g.email });

    if (user) {
      if (user.googleId && user.googleId !== g.sub) {
        throw new ApiError(
          403,
          'This email is linked to a different Google account'
        );
      }

      user.googleId = g.sub;
    } else {
      user = await User.create({
        googleId: g.sub,
        name: g.name || g.email.split('@')[0],
        email: g.email,
        profilePhoto: g.picture || '',
        role: 'student',
        status: 'active',
      });
    }
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'Your account is inactive.');
  }

  user.lastLogin = new Date();

  if (g.picture) {
    user.profilePhoto = g.picture;
  }

  await user.save();

  return user;
};






