import { useEffect, useRef } from "react";
import axios from "axios";
import { AUTH_TOKEN_KEY, serverUrl } from "../main";
import { useDispatch } from "react-redux";
import { setAuthLoading, setUserData } from "../store/reducer/UserSlice";

const getCurrentUser = () => {
  const dispatch = useDispatch();
  const syncedRef = useRef(false);

  useEffect(() => {
    let active = true;

    const fetchUser = async () => {
      try {
        const result = await axios.get(`${serverUrl}/api/user/current`, {
          withCredentials: true,
        });
        if (!active) return;

        if (result.data?.token) {
          localStorage.setItem(AUTH_TOKEN_KEY, result.data.token);
        }

        if (result.data?.user) {
          const token =
            result.data.token || localStorage.getItem(AUTH_TOKEN_KEY);
          dispatch(
            setUserData(token ? { ...result.data, token } : result.data)
          );
          syncedRef.current = true;
        }
      } catch (error) {
        if (!active) return;
        const status = error?.response?.status;
        // Clear session ONLY if server explicitly confirms auth failure (401/403), NEVER on Render cold start or offline state
        if (status === 401 || status === 403) {
          dispatch(setUserData(null));
          syncedRef.current = true;
        }
      } finally {
        if (active) {
          dispatch(setAuthLoading(false));
        }
      }
    };

    fetchUser();

    const handleOnline = () => {
      if (!syncedRef.current) {
        fetchUser();
      }
    };
    window.addEventListener("online", handleOnline);

    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
    };
  }, [dispatch]);
};

export default getCurrentUser;
