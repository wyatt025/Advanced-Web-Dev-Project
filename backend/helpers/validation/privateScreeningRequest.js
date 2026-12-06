const { DateTime } = require('luxon');
const { emailAddress } = require('./emailAddress');

function invalid(message) {
    const error = new Error(message);
    error.code = 'INVALID_REQUEST';
    throw error;
}

function text(value, label, max) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
        invalid(`Enter a valid ${label} (maximum ${max} characters).`);
    }
    return value.trim();
}

function validatePrivateScreeningRequest(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Enter request details.');
    const { movieId, cinemaId, localStart } = input;
    if (!Number.isSafeInteger(movieId) || movieId < 1 || !Number.isSafeInteger(cinemaId) || cinemaId < 1) {
        invalid('Select a movie and cinema.');
    }
    if (typeof localStart !== 'string') invalid('Enter a date and time.');
    const start = DateTime.fromFormat(localStart, "yyyy-MM-dd'T'HH:mm", { zone: 'Europe/Helsinki' });
    if (!start.isValid || start.toFormat("yyyy-MM-dd'T'HH:mm") !== localStart || start.getPossibleOffsets().length !== 1) {
        invalid('Enter a valid, unambiguous date and time in Finland.');
    }
    if (start.toMillis() <= Date.now()) invalid('The requested time must be in the future.');
    const companyName = text(input.companyName, 'business name', 255);
    const companyId = text(input.companyId, 'business ID', 100);
    const phone = text(input.phone, 'phone number', 50);
    const email = text(input.email, 'email address', 254);
    if (!emailAddress(email)) invalid('Enter a valid email address.');
    return { movieId, cinemaId, requestedAt: start.toUTC().toFormat('yyyy-MM-dd HH:mm:ss'), companyName, companyId, phone, email };
}

module.exports = { validatePrivateScreeningRequest };
