import axios from "axios";

export const API_URL = (import.meta.env.VITE_API_URL, "");

if (!import.meta.env.VITE_API_URL) {
  console.warn("VITE_API_URL is not set, falling back to", API_URL);
}

const client = axios.create({
  baseURL: API_URL,
  timeout: 60000, // Render free tier can take ~30-60s to wake up
});

// attach token to every request
client.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// handle expired / invalid tokens globally
client.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const isAuthCall = error.config?.url?.includes("/api/auth/login") ||
                       error.config?.url?.includes("/api/auth/register");

    if (status === 401 && !isAuthCall) {
      localStorage.removeItem("token");
      if (window.location.pathname !== "/login") {
        window.location.href = "/login"; // change to your login route
      }
    }
    return Promise.reject(error);
  }
);

export default client;
