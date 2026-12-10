const nodemailer = require('nodemailer');
const { createClient } = require('redis');
const { randomInt } = require('node:crypto');

const redisClient = createClient({
  socket: {
    host: process.env.REDIS_HOST || 'redis-otp',
    port: Number(process.env.REDIS_PORT) || 6379,
  },
  password: process.env.REDIS_PASSWORD,
});

redisClient.on('error', (err) => console.error('Redis Error:', err));
redisClient.connect(); // No top-level await in CommonJS

const transporter = nodemailer.createTransport({
  host: 'smtp.protonmail.ch',
  port: 587,
  secure: false, // STARTTLS on port 587
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

async function sendRegistrationOtp(email, pendingUserData) {
  const otp = randomInt(100000, 999999).toString();

  // Store both the OTP and pending registration data for 5 minutes (300s)
  const payload = JSON.stringify({ otp, ...pendingUserData });
  await redisClient.set(`pending_reg:${email}`, payload, { EX: 300 });

  await transporter.sendMail({
    from: `"Rio Cinema" <${process.env.SMTP_USER}>`,
    to: email,
    subject: 'Your Verification Code — Rio Cinema',
    text: `Your account verification code is: ${otp}\n\nThis code expires in 5 minutes.`,
  });

  console.log(`OTP sent to ${email}`);
}

async function verifyRegistrationOtp(email, inputOtp) {
  const raw = await redisClient.get(`pending_reg:${email}`);
  if (!raw) return null;

  const data = JSON.parse(raw);
  if (data.otp !== String(inputOtp).trim()) {
    return null;
  }

  await redisClient.del(`pending_reg:${email}`);
  return data; // Returns { normalizedUsername, email, passwordHash }
}

module.exports = { sendRegistrationOtp, verifyRegistrationOtp };
