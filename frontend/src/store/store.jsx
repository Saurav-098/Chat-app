import { configureStore } from "@reduxjs/toolkit";
import userSlice from "./reducer/UserSlice";
import messageSlice from "./reducer/MessageSlice";

export const store = configureStore({
  reducer: {
    user: userSlice,
    message: messageSlice,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        // Socket.IO instance is intentionally stored in user.socket
        ignoredActions: ["user/setSocket"],
        ignoredPaths: ["user.socket"],
      },
    }),
});
