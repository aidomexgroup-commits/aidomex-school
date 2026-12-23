import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import App from "./App";
import Measuring, { PageErrors } from "./components/Measuring";
import { watchErrors } from "./lib/faults";
import "./index.css";

watchErrors();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PageErrors><App /></PageErrors>
        <Measuring />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
