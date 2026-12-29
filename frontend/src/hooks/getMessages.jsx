import { useEffect } from "react";
import axios from "axios";
import { serverUrl } from "../main";
import { useDispatch, useSelector } from "react-redux";
import { setMessages } from "../store/reducer/MessageSlice";

const chatMemoryCache = new Map();

const getMessage = () => {
  const dispatch = useDispatch();

  const selectedId = useSelector((state) => state.user.selectedUser?._id);
  const isFriend = useSelector(
    (state) => state.user.selectedUser?.isFriend !== false
  );
  const messages = useSelector((state) => state.message.messages);

  // Keep per-chat memory cache fresh so switching back is instant (0ms)
  useEffect(() => {
    if (selectedId && isFriend && Array.isArray(messages)) {
      const now = Date.now();
      chatMemoryCache.set(
        String(selectedId),
        messages.filter(
          (m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now
        )
      );
    }
  }, [selectedId, isFriend, messages]);

  useEffect(() => {
    if (!selectedId || !isFriend) {
      dispatch(setMessages([]));
      return;
    }

    let cancelled = false;
    const cached = chatMemoryCache.get(String(selectedId));
    if (cached) {
      const now = Date.now();
      dispatch(
        setMessages(
          cached.filter(
            (m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now
          )
        )
      );
    } else {
      dispatch(setMessages([]));
    }

    const fetchMessages = async () => {
      try {
        const result = await axios.get(
          `${serverUrl}/api/message/get/${selectedId}`,
          {
            withCredentials: true,
          }
        );

        if (!cancelled) {
          dispatch(setMessages(result.data));
        }
      } catch (error) {
        if (cancelled) return;
        if (error.response?.status === 400 || error.response?.status === 403) {
          dispatch(setMessages([]));
          return;
        }

        console.log("GET MESSAGE ERROR:", error);
      }
    };

    fetchMessages();
    return () => {
      cancelled = true;
    };
  }, [selectedId, isFriend, dispatch]);
};

export default getMessage;
