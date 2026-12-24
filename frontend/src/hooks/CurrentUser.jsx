import { useEffect } from "react";
import axios from "axios";
import { AUTH_TOKEN_KEY, serverUrl } from "../main";
import { useDispatch } from "react-redux";
import { setUserData } from "../store/reducer/UserSlice";

const getCurrentUser = () => {
  const dispatch = useDispatch();

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const result = await axios.get(`${serverUrl}/api/user/current`, {
          withCredentials: true,
        });
        dispatch(setUserData(result.data));
      } catch (error) {
        if (error?.response?.status === 401) {
          localStorage.removeItem(AUTH_TOKEN_KEY);
        }
      }
    };
    fetchUser();
  }, [dispatch]);
};

export default getCurrentUser;
