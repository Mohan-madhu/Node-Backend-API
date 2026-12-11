const express = require('express');
const crypto = require('crypto');

const router = express.Router();

const { pool, poolConnect, sql } = require('../../config/db_harry_clinton');

const EmailService = require('./MAIL_SERVICE/services');

const { hashPassword, comparePassword, generateToken } = require('./helpers');

const E_Mail_OTP_Map = new Map();
const Password_Reset_Map = new Map();

const E_MAIL_SERVICE = new EmailService();

const SHOW_ERROR_DETAILS =
  process.env.SHOW_ERROR_DETAILS === 'true' ||
  process.env.NODE_ENV !== 'production';

function safeRequestBody(body = {}) {
  const clone = { ...body };

  if (clone.password) clone.password = '[HIDDEN]';
  if (clone.old_password) clone.old_password = '[HIDDEN]';
  if (clone.new_password) clone.new_password = '[HIDDEN]';
  if (clone.otp) clone.otp = '[HIDDEN]';
  if (clone.transaction_id) clone.transaction_id = '[HIDDEN]';

  return clone;
}

function logServerError(routeName, err, req) {
  const requestId = crypto.randomUUID();

  console.error('\n================ SERVER ERROR ================');
  console.error('Request ID:', requestId);
  console.error('Route:', routeName);
  console.error('Method:', req.method);
  console.error('URL:', req.originalUrl);
  console.error('Body:', safeRequestBody(req.body));
  console.error('Error name:', err?.name);
  console.error('Error message:', err?.message);
  console.error('Error code:', err?.code);
  console.error('Error number:', err?.number);
  console.error('Error lineNumber:', err?.lineNumber);
  console.error('Error state:', err?.state);
  console.error('Full error object:', err);
  console.error('Stack:', err?.stack);
  console.error('==============================================\n');

  return requestId;
}

function sendError(res, req, routeName, err, data = {}) {
  const requestId = logServerError(routeName, err, req);

  return res.status(500).json({
    Status: '0',
    Message: err?.message || 'Internal server error',
    Response: null,
    ResponseCode: '500',
    RequestId: requestId,
    RequestReceived: safeRequestBody(data),
    Debug: SHOW_ERROR_DETAILS
      ? {
          name: err?.name || null,
          message: err?.message || String(err),
          code: err?.code || null,
          number: err?.number || null,
          state: err?.state || null,
          lineNumber: err?.lineNumber || null,
          stack: err?.stack || null,
        }
      : undefined,
  });
}

/**
 * ==============================
 * REGISTER USER
 * ==============================
 */
router.post('/Register', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.full_name || !data.email_id || !data.password || !data.rcu) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (full_name, email_id, password, rcu)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    const hashedPassword = await hashPassword(data.password);

    await poolConnect;

    const request = pool.request()
      .input('full_name', sql.VarChar(255), data.full_name)
      .input('email_id', sql.VarChar(255), data.email_id)
      .input('mobile_number', sql.VarChar(50), data.mobile_number ?? null)
      .input('profile_url', sql.VarChar(255), data.profile_url ?? 'No File Uploaded')
      .input('password_hash', sql.VarChar(255), hashedPassword)
      .input('rcu', sql.VarChar(100), data.rcu)
      .output('user_id', sql.VarChar(36))
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const result = await request.execute('sp_register_user');

    const success = result.output?.success ?? 0;
    const message = result.output?.message ?? '';
    const userId = result.output?.user_id ?? null;

    return res.json({
      Status: success.toString(),
      Message: message,
      Response: { user_id: userId },
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Register', err, data);
  }
});

/**
 * ==============================
 * PASSWORD LOGIN
 * ==============================
 */
router.post('/Password-Login', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id || !data.password) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id, password)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    await poolConnect;

    const getPassRequest = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500))
      .output('password_hash', sql.VarChar(255));

    const getPassResult = await getPassRequest.execute('sp_get_user_password');

    const getPassSuccess = getPassResult.output?.success ?? 0;
    const getPassMessage = getPassResult.output?.message ?? '';
    const storedPasswordHash = getPassResult.output?.password_hash ?? null;

    if (!getPassSuccess || !storedPasswordHash) {
      return res.json({
        Status: '0',
        Message: getPassMessage || 'User not found',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const isPasswordValid = await comparePassword(data.password, storedPasswordHash);

    if (!isPasswordValid) {
      return res.json({
        Status: '0',
        Message: 'Password is incorrect',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const loginRequest = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .input('password_hash', sql.VarChar(255), storedPasswordHash)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const loginResult = await loginRequest.execute('sp_login_user');

    const loginSuccess = loginResult.output?.success ?? 0;
    const loginMessage = loginResult.output?.message ?? '';
    const loginUserRow = loginResult.recordset?.[0] ?? null;
    const userRoles = loginResult.recordsets?.[1] ?? [];

    return res.json({
      Status: loginSuccess.toString(),
      Message: loginMessage,
      Response: {
        user: loginUserRow,
        roles: userRoles,
      },
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Password-Login', err, data);
  }
});

/**
 * ==============================
 * OTP LOGIN
 * ==============================
 */
router.post('/OTP-Login', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    await poolConnect;

    const request = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const result = await request.execute('sp_otp_login_user');

    const success = result.output?.success ?? 0;
    const message = result.output?.message ?? '';
    const userRow = result.recordset?.[0] ?? null;

    if (success === true && userRow) {
      const loginData = {
        Status: success.toString(),
        Message: message,
        Response: userRow,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      };

      console.log('User exists for OTP login:', userRow.email_id);

      const OTP = crypto.randomInt(1000, 10000);
      const E_MAIL = data.email_id;

      E_Mail_OTP_Map.set(E_MAIL, {
        OTP: OTP,
        DATA: loginData,
        emailSent: false,
        emailError: null,
        createdAt: Date.now(),
        expiresAt: Date.now() + 5 * 60 * 1000,
      });

      E_MAIL_SERVICE.sendOTPEmail(E_MAIL, OTP)
        .then(mailRes => {
          console.log('OTP Email sent successfully:', mailRes?.messageId);

          const entry = E_Mail_OTP_Map.get(E_MAIL);

          if (entry) {
            entry.emailSent = true;
            E_Mail_OTP_Map.set(E_MAIL, entry);
          }
        })
        .catch(mailErr => {
          console.error('\n========== OTP EMAIL SEND ERROR ==========');
          console.error('Email:', E_MAIL);
          console.error('Message:', mailErr?.message);
          console.error('Full error:', mailErr);
          console.error('Stack:', mailErr?.stack);
          console.error('==========================================\n');

          const entry = E_Mail_OTP_Map.get(E_MAIL);

          if (entry) {
            entry.emailError = mailErr?.message || String(mailErr);
            E_Mail_OTP_Map.set(E_MAIL, entry);
          }
        });

      return res.json({
        Status: '1',
        Message: 'User Data Exists. OTP Sent',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    return res.json({
      Status: success.toString(),
      Message: message,
      Response: userRow,
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/OTP-Login', err, data);
  }
});

/**
 * ==============================
 * VERIFY LOGIN OTP
 * ==============================
 */
router.post('/Verify-Login-OTP', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id || !data.otp) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id, otp)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    const storedEntry = E_Mail_OTP_Map.get(data.email_id);

    if (!storedEntry) {
      return res.json({
        Status: '0',
        Message: 'No OTP request found for this email',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    if (storedEntry.expiresAt && Date.now() > storedEntry.expiresAt) {
      E_Mail_OTP_Map.delete(data.email_id);

      return res.json({
        Status: '0',
        Message: 'OTP expired',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    if (storedEntry.emailError) {
      E_Mail_OTP_Map.delete(data.email_id);

      return res.json({
        Status: '0',
        Message: 'Email failed to send: ' + storedEntry.emailError,
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    if (storedEntry.OTP.toString() === data.otp.toString()) {
      const responseData = storedEntry.DATA;

      E_Mail_OTP_Map.delete(data.email_id);

      return res.json(responseData);
    }

    return res.json({
      Status: '0',
      Message: 'Invalid OTP',
      Response: null,
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Verify-Login-OTP', err, data);
  }
});

/**
 * ==============================
 * FORGOT PASSWORD
 * ==============================
 */
router.post('/Forgot-Password', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    await poolConnect;

    const userRequest = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const userResult = await userRequest.execute('sp_otp_login_user');

    const userSuccess = userResult.output?.success ?? 0;
    const userMessage = userResult.output?.message ?? '';
    const userRow = userResult.recordset?.[0] ?? null;

    if (!userSuccess || !userRow) {
      return res.json({
        Status: '0',
        Message: userMessage || 'User not found',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const resetToken = generateToken();
    const expiresAt = Date.now() + 15 * 60 * 1000;

    Password_Reset_Map.set(resetToken, {
      user_id: userRow.user_id,
      email_id: data.email_id,
      expiresAt,
    });

    E_MAIL_SERVICE.sendPasswordResetEmail(data.email_id, resetToken)
      .then(mailRes => {
        console.log('Reset email sent:', mailRes?.messageId);
      })
      .catch(mailErr => {
        console.error('\n======= PASSWORD RESET EMAIL SEND ERROR =======');
        console.error('Email:', data.email_id);
        console.error('Message:', mailErr?.message);
        console.error('Full error:', mailErr);
        console.error('Stack:', mailErr?.stack);
        console.error('===============================================\n');
      });

    return res.json({
      Status: '1',
      Message: 'Reset link sent to email (valid for 15 minutes)',
      Response: {
        transaction_id: resetToken,
      },
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Forgot-Password', err, data);
  }
});

/**
 * ==============================
 * RESET PASSWORD
 * ==============================
 */
router.post('/Reset-Password', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id || !data.old_password || !data.new_password || !data.luu) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id, old_password, new_password, luu)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    await poolConnect;

    const getPassRequest = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500))
      .output('password_hash', sql.VarChar(255));

    const getPassResult = await getPassRequest.execute('sp_get_user_password');

    const getPassSuccess = getPassResult.output?.success ?? 0;
    const getPassMessage = getPassResult.output?.message ?? '';
    const storedPasswordHash = getPassResult.output?.password_hash ?? null;

    if (!getPassSuccess || !storedPasswordHash) {
      return res.json({
        Status: '0',
        Message: getPassMessage || 'User not found',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const isOldPasswordValid = await comparePassword(data.old_password, storedPasswordHash);

    if (!isOldPasswordValid) {
      return res.json({
        Status: '0',
        Message: 'Old password is incorrect',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const hashedNewPassword = await hashPassword(data.new_password);

    const request = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .input('old_password_hash', sql.VarChar(255), storedPasswordHash)
      .input('new_password_hash', sql.VarChar(255), hashedNewPassword)
      .input('luu', sql.VarChar(100), data.luu)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const result = await request.execute('sp_reset_password');

    const output = result.output ?? {};

    return res.json({
      Status: output.success?.toString?.() ?? '0',
      Message: output.message ?? '',
      Response: null,
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Reset-Password', err, data);
  }
});

/**
 * ==============================
 * FORGOT PASSWORD CONFIRM
 * ==============================
 */
router.post('/Forgot-Password-Confirm', async (req, res) => {
  const data = req.body ?? {};

  try {
    if (!data.email_id || !data.transaction_id || !data.new_password || !data.luu) {
      return res.status(405).json({
        Status: '0',
        Message: 'Required fields missing (email_id, transaction_id, new_password, luu)',
        Response: null,
        ResponseCode: '405',
        RequestReceived: safeRequestBody(data),
      });
    }

    const tokenEntry = Password_Reset_Map.get(data.transaction_id);

    if (!tokenEntry || tokenEntry.email_id !== data.email_id) {
      return res.json({
        Status: '0',
        Message: 'Invalid or expired transaction',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    if (tokenEntry.expiresAt && Date.now() > tokenEntry.expiresAt) {
      Password_Reset_Map.delete(data.transaction_id);

      return res.json({
        Status: '0',
        Message: 'Reset link expired',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    await poolConnect;

    const getPassRequest = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500))
      .output('password_hash', sql.VarChar(255));

    const getPassResult = await getPassRequest.execute('sp_get_user_password');

    const getPassSuccess = getPassResult.output?.success ?? 0;
    const getPassMessage = getPassResult.output?.message ?? '';
    const storedPasswordHash = getPassResult.output?.password_hash ?? null;

    if (!getPassSuccess || !storedPasswordHash) {
      return res.json({
        Status: '0',
        Message: getPassMessage || 'User not found',
        Response: null,
        ResponseCode: '200',
        RequestReceived: safeRequestBody(data),
      });
    }

    const hashedNewPassword = await hashPassword(data.new_password);

    const request = pool.request()
      .input('email_id', sql.VarChar(255), data.email_id)
      .input('old_password_hash', sql.VarChar(255), storedPasswordHash)
      .input('new_password_hash', sql.VarChar(255), hashedNewPassword)
      .input('luu', sql.VarChar(100), data.luu)
      .output('success', sql.Bit)
      .output('message', sql.VarChar(500));

    const result = await request.execute('sp_reset_password');

    const output = result.output ?? {};

    Password_Reset_Map.delete(data.transaction_id);

    return res.json({
      Status: output.success?.toString?.() ?? '0',
      Message: output.message ?? '',
      Response: null,
      ResponseCode: '200',
      RequestReceived: safeRequestBody(data),
    });

  } catch (err) {
    return sendError(res, req, '/Forgot-Password-Confirm', err, data);
  }
});

module.exports = router;