import { useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { IoIosArrowRoundBack } from "react-icons/io";
import { FaCamera, FaCheck, FaCopy, FaSearchPlus } from "react-icons/fa";
import axios from "axios";
import dp from "../assets/dp.png";
import { serverUrl } from "../main";
import { setUserData } from "../store/reducer/UserSlice";
import ImageLightbox from "../components/ImageLightbox";
import ImageCropModal from "../components/ImageCropModal";

const Profile = () => {
  const { userData } = useSelector((state) => state.user);
  const user = userData?.user || userData;

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || "");
  const [frontendImage, setFrontendImage] = useState(user?.image || null);
  const [backendImage, setBackendImage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPhotoViewer, setShowPhotoViewer] = useState(false);
  const [cropSourceUrl, setCropSourceUrl] = useState(null);
  const [err, setErr] = useState("");

  const image = useRef();

  const handleImage = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (cropSourceUrl) URL.revokeObjectURL(cropSourceUrl);
    setCropSourceUrl(URL.createObjectURL(file));
    // Reset input so user can re-pick the same file if cancelled
    e.target.value = "";
  };

  const handleCropConfirm = (croppedFile, previewUrl) => {
    if (cropSourceUrl) URL.revokeObjectURL(cropSourceUrl);
    setCropSourceUrl(null);
    setBackendImage(croppedFile);
    setFrontendImage(previewUrl);
  };

  const handleCropCancel = () => {
    if (cropSourceUrl) URL.revokeObjectURL(cropSourceUrl);
    setCropSourceUrl(null);
  };

  const handleCopyCode = async () => {
    if (!user?.friendCode) return;
    try {
      await navigator.clipboard.writeText(user.friendCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr("Could not copy code automatically.");
    }
  };

  const handleProfile = async (e) => {
    e.preventDefault();
    setErr("");
    setSaving(true);

    try {
      const formData = new FormData();
      formData.append("name", name.trim());

      if (backendImage) {
        formData.append("image", backendImage);
      }

      const result = await axios.put(
        `${serverUrl}/api/user/profile`,
        formData,
        { withCredentials: true }
      );
      dispatch(setUserData(result.data));
      navigate("/");
    } catch (error) {
      console.log(error);
      setErr(
        error?.response?.data?.message ||
          "Could not update profile. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-[28px] border border-rose-100 shadow-[0_12px_40px_rgba(244,63,94,0.12)] overflow-hidden">
        {/* Curved Header (matches Private Space theme) */}
        <div className="relative bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-6 pt-7 pb-10 rounded-b-[45px] text-center shadow-[0_8px_25px_rgba(244,63,94,0.18)]">
          <button
            type="button"
            onClick={() => navigate("/")}
            aria-label="Back to chats"
            className="absolute left-4 top-5 w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition cursor-pointer"
          >
            <IoIosArrowRoundBack className="text-3xl" />
          </button>

          <div className="inline-flex items-center gap-2 text-white text-xl font-bold tracking-wide">
            <span>Private Space</span>
            <span className="text-white/80 text-lg">♡</span>
          </div>

          <h1 className="text-white text-2xl font-bold mt-2">Your Profile</h1>

          <p className="text-rose-100 mt-1 text-sm">
            Manage your profile information 💕
          </p>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 -mt-2">
          {/* Profile Photo */}
          <div className="flex flex-col items-center mb-6">
            <div
              className="relative cursor-pointer group"
              onClick={() => image.current.click()}
            >
              <div className="w-28 h-28 rounded-full overflow-hidden bg-rose-50 border-4 border-white shadow-[0_8px_25px_rgba(244,63,94,0.18)] ring-2 ring-rose-200">
                <img
                  src={frontendImage || dp}
                  alt="Profile"
                  className="w-full h-full object-cover"
                />
              </div>

              {/* Camera Icon Badge */}
              <div className="absolute bottom-1 right-1 bg-gradient-to-br from-rose-500 to-pink-500 hover:opacity-95 w-9 h-9 rounded-full flex items-center justify-center border-[3px] border-white shadow-md transition">
                <FaCamera className="text-white text-sm" />
              </div>

              {/* Hover Overlay */}
              <div className="absolute inset-0 rounded-full bg-rose-900/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                <FaCamera className="text-white text-xl" />
              </div>
            </div>

            <p className="text-xs text-slate-400 mt-3">
              Tap photo to change profile picture
            </p>

            <button
              type="button"
              onClick={() => setShowPhotoViewer(true)}
              className="mt-2 px-3 py-1 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-500 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <FaSearchPlus className="text-[11px]" />
              View &amp; Zoom Photo
            </button>
          </div>

          {/* Friend Code Pill */}
          {user?.friendCode && (
            <div className="mb-5 bg-rose-50/80 border border-rose-100 rounded-2xl px-4 py-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
                  Your Friend Code
                </p>
                <p className="font-mono text-base font-bold tracking-widest text-rose-600 select-all">
                  {user.friendCode}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                {copied ? <FaCheck /> : <FaCopy />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}

          {/* Form */}
          <form className="space-y-4" onSubmit={handleProfile}>
            <input
              type="file"
              accept="image/*"
              ref={image}
              hidden
              onChange={handleImage}
            />

            {/* Name */}
            <div>
              <label
                htmlFor="name"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
              >
                Name
              </label>

              <input
                id="name"
                type="text"
                placeholder="Enter your name"
                className="w-full bg-rose-50/60 border border-rose-100 rounded-2xl px-4 py-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
                onChange={(e) => setName(e.target.value)}
                value={name}
              />
            </div>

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
                readOnly
                name="username"
                value={user?.username || ""}
                className="w-full bg-slate-50 border border-rose-100 rounded-2xl px-4 py-3 text-sm text-slate-500 outline-none cursor-not-allowed"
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
                readOnly
                name="email"
                value={user?.email || ""}
                className="w-full bg-slate-50 border border-rose-100 rounded-2xl px-4 py-3 text-sm text-slate-500 outline-none cursor-not-allowed"
              />
            </div>

            {err && (
              <p className="bg-rose-50 border border-rose-200 text-rose-600 text-sm rounded-xl px-3.5 py-2.5">
                {err}
              </p>
            )}

            {/* Save Button */}
            <button
              type="submit"
              className="w-full mt-2 bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 hover:opacity-95 text-white font-semibold rounded-2xl py-3 shadow-[0_6px_20px_rgba(244,63,94,0.28)] active:scale-[0.98] transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              disabled={saving}
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        </div>
      </div>

      <ImageLightbox
        isOpen={showPhotoViewer}
        src={frontendImage || dp}
        title={user?.name || user?.username || "Your Profile"}
        subtitle={user?.username ? `@${user.username}` : ""}
        onClose={() => setShowPhotoViewer(false)}
      />

      <ImageCropModal
        isOpen={Boolean(cropSourceUrl)}
        imageSrc={cropSourceUrl}
        onCancel={handleCropCancel}
        onConfirm={handleCropConfirm}
      />
    </div>
  );
};

export default Profile;
