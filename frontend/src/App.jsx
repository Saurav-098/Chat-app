import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { io } from "socket.io-client";
import Mainroutes from "./routes/Mainroutes";
import getCurrentUser from "./hooks/CurrentUser";
import getOtherUsers from "./hooks/OtherUsers";
import { serverUrl } from "./main";
import { setonlineUsers, setSocket } from "./store/reducer/UserSlice";
import VideoCallManager from "./components/VideoCallManager";
import LocationConsentManager from "./components/LocationConsentManager";
import NotificationManager from "./components/NotificationManager";
import OtaUpdateManager from "./components/OtaUpdateManager";

const App = () => {
  getCurrentUser();
  getOtherUsers();
  const { userData } = useSelector((state) => state.user);
  const currentUserId = userData?.user?._id || userData?._id || null;
  const dispatch = useDispatch();

  useEffect(() => {
    if (!currentUserId) {
      dispatch(setSocket(null));
      return;
    }

    const socketio = io(`${serverUrl}`, {
      query: { userId: currentUserId },
      transports: ["websocket", "polling"],
    });
    dispatch(setSocket(socketio));

    socketio.on("getOnlineUsers", (users) => {
      dispatch(setonlineUsers(users));
    });

    return () => {
      socketio.close();
      dispatch(setSocket(null));
    };
  }, [currentUserId, dispatch]);

  return (
    <>
      <Mainroutes />
      <OtaUpdateManager />
      {currentUserId && <VideoCallManager />}
      {currentUserId && <LocationConsentManager />}
      {currentUserId && <NotificationManager />}
    </>
  );
};

export default App;
