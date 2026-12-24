import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { useDispatch } from "react-redux";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import { AUTH_TOKEN_KEY, serverUrl } from "../main";
import { setUserData } from "../store/reducer/UserSlice";

const Register = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleSignup = async (e) => {
    e.preventDefault();
    setErr("");
    setLoading(true);

    try {
      const result = await axios.post(
        `${serverUrl}/api/auth/signup`,
        { username: username.trim(), email: email.trim(), password },
        { withCredentials: true }
      );
      if (result.data?.token) {
        localStorage.setItem(AUTH_TOKEN_KEY, result.data.token);
      }
      dispatch(setUserData(result.data));
      setUsername("");
      setEmail("");
      setPassword("");
      navigate("/profile");
    } catch (error) {
      console.log(error);
      setErr(
        error?.response?.data?.message ||
          "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-[28px] border border-rose-100 shadow-[0_12px_40px_rgba(244,63,94,0.12)] overflow-hidden">
        {/* Curved Header */}
        <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-6 pt-8 pb-9 rounded-b-[45px] text-center shadow-[0_8px_25px_rgba(244,63,94,0.18)]">
          <div className="inline-flex items-center gap-2 text-white text-2xl font-bold tracking-wide">
            <span>Private Space</span>
            <span className="text-white/80 text-xl">♡</span>
          </div>

          <h1 className="text-white text-2xl sm:text-[26px] font-bold mt-4">
            Create Account
          </h1>

          <p className="text-rose-100 mt-1 text-sm">
            Join and start chatting with friends 💕
          </p>
        </div>

        {/* Form Body */}
        <div className="p-6 sm:p-8">
          <form onSubmit={handleSignup} className="space-y-4">
            {/* Username */}
            <div>
              <label
                htmlFor="username"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
              >
                Username
              </label>

              <input
                id="username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Choose a username"
                className="w-full bg-rose-50/60 border border-rose-100 rounded-2xl px-4 py-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
              />
            </div>

            {/* Email */}
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
              >
                Email
              </label>

              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full bg-rose-50/60 border border-rose-100 rounded-2xl px-4 py-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
              />
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
              >
                Password
              </label>

              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password (min 6 chars)"
                  className="w-full bg-rose-50/60 border border-rose-100 rounded-2xl px-4 py-3 pr-12 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 p-1.5 rounded-lg transition cursor-pointer"
                >
                  {showPassword ? <FaEyeSlash /> : <FaEye />}
                </button>
              </div>
            </div>

            {/* Error */}
            {err && (
              <p className="bg-rose-50 border border-rose-200 text-rose-600 text-sm rounded-xl px-3.5 py-2.5">
                {err}
              </p>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 hover:opacity-95 text-white font-semibold rounded-2xl py-3 shadow-[0_6px_20px_rgba(244,63,94,0.28)] active:scale-[0.98] transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? "Creating account..." : "Sign up"}
            </button>
          </form>

          <p className="text-center text-sm text-slate-500 mt-6">
            Already have an account?{" "}
            <Link
              to="/login"
              className="text-rose-500 font-semibold hover:text-rose-600 hover:underline transition"
            >
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Register;
