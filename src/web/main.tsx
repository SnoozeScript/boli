import "@fontsource-variable/dm-sans";
import "./style.css";
import { AudioLines } from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [status, setStatus] = useState("Connecting…");
  useEffect(() => {
    fetch("/api/health")
      .then((res) => setStatus(res.ok ? "Workspace online" : "Service unavailable"))
      .catch(() => setStatus("Connection failed"));
  }, []);
  return (
    <main>
      <AudioLines size={52} />
      <h1>Boli</h1>
      <p>Multilingual voice surveys</p>
      <small>{status}</small>
    </main>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
