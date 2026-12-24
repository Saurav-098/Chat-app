const crypto = require("crypto");

// Ambiguous characters (0, O, 1, I, L) omitted for easy sharing
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateFriendCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
  }
  return `SK-${code}`;
}

function normalizeFriendCode(raw = "") {
  const cleaned = String(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  if (cleaned.startsWith("SK") && cleaned.length === 8) {
    return `SK-${cleaned.slice(2)}`;
  }
  if (cleaned.length === 6) {
    return `SK-${cleaned}`;
  }
  return String(raw).trim().toUpperCase();
}

async function generateUniqueFriendCode(userModel) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = generateFriendCode();
    const exists = await userModel.exists({ friendCode: candidate });
    if (!exists) return candidate;
  }
  throw new Error("Could not generate unique friend code");
}

async function ensureFriendCode(user, userModel) {
  if (!user.friendCode) {
    user.friendCode = await generateUniqueFriendCode(userModel);
    await user.save();
  }
  return user.friendCode;
}

module.exports = {
  generateFriendCode,
  normalizeFriendCode,
  generateUniqueFriendCode,
  ensureFriendCode,
};
