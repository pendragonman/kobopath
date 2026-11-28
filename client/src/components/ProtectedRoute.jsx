import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Loader from "./Loader";

function ProtectedRoute({ children, guestElement }) {
  const { user, loading } = useAuth();

  if (loading) return <Loader full />;
  if (!user) return guestElement ?? <Navigate to="/login" replace />;

  return children;
}

export default ProtectedRoute;
