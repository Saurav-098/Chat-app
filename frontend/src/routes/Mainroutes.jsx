import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useSelector } from "react-redux";
import Login from "../pages/Login";
import Register from "../pages/Register";
import Home from "../pages/Home";
import Profile from "../pages/Profile";
import AdminPanel from "../pages/AdminPanel";

const Mainroutes = () => {
  const { userData } = useSelector((state) => state.user);
  const currentUser = userData?.user || userData;
  const isAdmin = currentUser?.role === "admin";

  return (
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
  );
};

export default Mainroutes;
