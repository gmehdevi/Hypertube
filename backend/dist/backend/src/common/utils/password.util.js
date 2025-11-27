"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashPassword = hashPassword;
exports.verifyPassword = verifyPassword;
const bcrypt = require("bcrypt");
const DEFAULT_ROUNDS = 10;
async function hashPassword(plain, rounds = DEFAULT_ROUNDS) {
    return bcrypt.hash(plain, rounds);
}
async function verifyPassword(plain, hash) {
    return bcrypt.compare(plain, hash);
}
//# sourceMappingURL=password.util.js.map