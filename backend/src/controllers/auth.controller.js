const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const userModel = require("../models/user.model");
const {
  generateUniqueFriendCode,
  ensureFriendCode,
} = require("../utils/friendCode");

function safeUser(user) {
  return {
    _id: user._id,
    name: user.name,
    username: user.username,
    email: user.email,
    image: user.image,
    role: user.role || "user",
    friendCode: user.friendCode,
  };
}

const SESSION_DURATION_MS = 365 * 24 * 60 * 60 * 1000;

function setAuthCookie(req, res, userId) {
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: "365d",
  });
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production";

  res.cookie("token", token, {
    httpOnly: true,
    maxAge: SESSION_DURATION_MS,
    sameSite: isHttps ? "None" : "Lax",
    secure: isHttps,
  });

  return token;
}

async function registerUser(req, res) {
  try {
    const { username, email, password } = req.body;

    if (!username?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        message: "Username, email and password are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters",
      });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    const isUsernameAlreadyExists = await userModel.findOne({
      username: cleanUsername,
    });
    if (isUsernameAlreadyExists) {
      return res.status(400).json({
        message: "Username already registered",
      });
    }

    const isUserAlreadyExists = await userModel.findOne({ email: cleanEmail });
    if (isUserAlreadyExists) {
      return res.status(400).json({
        message: "User email already registered",
      });
    }

    const hashPassword = await bcrypt.hash(password, 10);
    const friendCode = await generateUniqueFriendCode(userModel);

    const user = await userModel.create({
      username: cleanUsername,
      email: cleanEmail,
      password: hashPassword,
      friendCode,
    });

    const token = setAuthCookie(req, res, user._id);

    return res.status(201).json({
      message: "User registered successfully",
      token,
      user: safeUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: `Register error: ${error.message}`,
    });
  }
}

async function loginUser(req, res) {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password) {
      return res.status(400).json({
        message: "Email and password are required",
      });
    }

    const user = await userModel.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      return res.status(400).json({
        message: "Invalid email id",
      });
    }

    const isPassword = await bcrypt.compare(password, user.password);
    if (!isPassword) {
      return res.status(400).json({
        message: "Invalid password",
      });
    }

    await ensureFriendCode(user, userModel);
    const token = setAuthCookie(req, res, user._id);

    return res.status(200).json({
      message: "User logged in successfully",
      token,
      user: safeUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: `Login error: ${error.message}`,
    });
  }
}

async function logoutUser(req, res) {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production";

  res.clearCookie("token", {
    httpOnly: true,
    sameSite: isHttps ? "None" : "Lax",
    secure: isHttps,
  });
  return res.status(200).json({
    message: "User logged out successfully",
  });
}

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
  setAuthCookie,
};
