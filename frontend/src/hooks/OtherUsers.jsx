import { useEffect } from "react";
import axios from "axios";
import { serverUrl } from "../main";
import { useDispatch, useSelector } from "react-redux";
import { setOtherUsers } from "../store/reducer/UserSlice";

const getOtherUsers = () => {
  const dispatch = useDispatch();
  const currentUserId = useSelector(
    (state) => state.user.userData?.user?._id || state.user.userData?._id
  );

  useEffect(() => {
    if (!currentUserId) return;

    const fetchUser = async () => {
      try {
        const result = await axios.get(`${serverUrl}/api/user/others`, {
          withCredentials: true,
        });
        dispatch(setOtherUsers(result.data));
      } catch (error) {
        console.log(error);
      }
    };
    fetchUser();
  }, [currentUserId, dispatch]);
};

export default getOtherUsers;
