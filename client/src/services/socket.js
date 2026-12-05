import { io } from 'socket.io-client';

const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? '/api' : 'http://localhost:5000/api');
const SOCKET_URL = API_BASE_URL.replace(/\/api\/?$/, '');

let socketInstance = null;

export const getSocket = () => socketInstance;

export const connectSocket = () => {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL || undefined, {
      withCredentials: true,
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      transports: ['websocket', 'polling'],
    });
  }

  if (!socketInstance.connected) {
    socketInstance.connect();
  }

  return socketInstance;
};

export const disconnectSocket = () => {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
};
