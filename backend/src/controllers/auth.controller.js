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

function setAuthCookie(res, userId) {
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
  res.cookie("token", token, {
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: process.env.NODE_ENV === "production" ? "None" : "Lax",
    secure: process.env.NODE_ENV === "production",
  });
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

    setAuthCookie(res, user._id);

    return res.status(201).json({
      message: "User registered successfully",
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
    setAuthCookie(res, user._id);

    return res.status(200).json({
      message: "User logged in successfully",
      user: safeUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: `Login error: ${error.message}`,
    });
  }
}

async function logoutUser(req, res) {
  res.clearCookie("token", {
    httpOnly: true,
    sameSite: process.env.NODE_ENV === "production" ? "None" : "Lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res.status(200).json({
    message: "User logged out successfully",
  });
}

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
};
