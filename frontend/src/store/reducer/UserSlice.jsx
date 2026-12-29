import { createSlice } from "@reduxjs/toolkit";

export const AUTH_TOKEN_KEY = "ps_auth_token";
export const CACHED_USER_KEY = "ps_cached_user";
const CACHED_FRIENDS_PREFIX = "ps_cached_friends_";

function getFriendsCacheKey(userData) {
  const uid = userData?.user?._id || userData?._id;
  return uid ? `${CACHED_FRIENDS_PREFIX}${uid}` : null;
}

function loadInitialAuth() {
  try {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const rawUser = localStorage.getItem(CACHED_USER_KEY);
    if (token && rawUser) {
      const parsedUser = JSON.parse(rawUser);
      const friendsKey = getFriendsCacheKey(parsedUser);
      const rawFriends = friendsKey ? localStorage.getItem(friendsKey) : null;
      return {
        userData: parsedUser,
        otherUsers: rawFriends ? JSON.parse(rawFriends) : null,
        authLoading: false,
      };
    }
    return {
      userData: null,
      otherUsers: null,
      authLoading: Boolean(token), // token exists without cached user -> wait for /current
    };
  } catch {
    return { userData: null, otherUsers: null, authLoading: false };
  }
}

const initialAuth = loadInitialAuth();

const userSlice = createSlice({
  name: "user",
  initialState: {
    userData: initialAuth.userData,
    authLoading: initialAuth.authLoading,
    otherUsers: initialAuth.otherUsers,
    selectedUser: null,
    socket: null,
    onlineUsers: null,
    searchData: null,
    callRequest: null, // { user, callType: "video" | "audio" }
    gameRequest: null, // { user }
  },
  reducers: {
    setUserData: (state, action) => {
      const prevFriendsKey = getFriendsCacheKey(state.userData);
      state.userData = action.payload;
      try {
        if (action.payload) {
          localStorage.setItem(CACHED_USER_KEY, JSON.stringify(action.payload));
          if (action.payload.token) {
            localStorage.setItem(AUTH_TOKEN_KEY, action.payload.token);
          }
        } else {
          localStorage.removeItem(CACHED_USER_KEY);
          localStorage.removeItem(AUTH_TOKEN_KEY);
          if (prevFriendsKey) {
            localStorage.removeItem(prevFriendsKey);
          }
        }
      } catch {
        // ignore storage quota errors
      }
    },
    setAuthLoading: (state, action) => {
      state.authLoading = Boolean(action.payload);
    },
    setOtherUsers: (state, action) => {
      state.otherUsers = action.payload;
      try {
        const friendsKey = getFriendsCacheKey(state.userData);
        if (friendsKey && Array.isArray(action.payload)) {
          localStorage.setItem(friendsKey, JSON.stringify(action.payload));
        }
      } catch {
        // ignore storage quota errors
      }
    },
    setSelectedUser: (state, action) => {
      state.selectedUser = action.payload;
    },
    setSocket: (state, action) => {
      state.socket = action.payload;
    },
    setonlineUsers: (state, action) => {
      state.onlineUsers = action.payload;
    },
    setSearchData: (state, action) => {
      state.searchData = action.payload;
    },
    setCallRequest: (state, action) => {
      state.callRequest = action.payload;
    },
    setGameRequest: (state, action) => {
      state.gameRequest = action.payload;
    },
  },
});

export const {
  setUserData,
  setAuthLoading,
  setOtherUsers,
  setSelectedUser,
  setSocket,
  setonlineUsers,
  setSearchData,
  setCallRequest,
  setGameRequest,
} = userSlice.actions;

export default userSlice.reducer;
