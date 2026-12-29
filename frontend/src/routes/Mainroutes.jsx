import React, { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useSelector } from "react-redux";
import Home from "../pages/Home";

const Login = lazy(() => import("../pages/Login"));
const Register = lazy(() => import("../pages/Register"));
const Profile = lazy(() => import("../pages/Profile"));
const AdminPanel = lazy(() => import("../pages/AdminPanel"));

const PageLoader = () => (
  <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50 flex flex-col items-center justify-center px-4">
    <div className="w-14 h-14 rounded-3xl bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 flex items-center justify-center text-white text-2xl font-bold shadow-lg shadow-rose-200 animate-pulse">
      ♡
    </div>
    <p className="mt-4 text-sm font-semibold text-rose-500">
      Opening Private Space...
    </p>
  </div>
);

const Mainroutes = () => {
  const { userData, authLoading } = useSelector((state) => state.user);
  const currentUser = userData?.user || userData;
  const isAdmin = currentUser?.role === "admin";

  if (authLoading && !userData) {
    return <PageLoader />;
  }

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route
          path="/signup"
          element={!userData ? <Register /> : <Navigate to="/profile" />}
        />
        <Route
          path="/login"
          element={!userData ? <Login /> : <Navigate to="/" />}
        />
        <Route
          path="/"
          element={userData ? <Home /> : <Navigate to="/login" />}
        />
        <Route
          path="/profile"
          element={userData ? <Profile /> : <Navigate to="/signup" />}
        />
        <Route
          path="/admin"
          element={userData && isAdmin ? <AdminPanel /> : <Navigate to="/" />}
        />
      </Routes>
    </Suspense>
  );
};

export default Mainroutes;
