import { useNavigate, useLocation } from "react-router-dom";
import {
  ClipboardList,
  Users,
  Cookie,
  Package,
  History,
} from "lucide-react";
import "./BottomNavigation.css";

export default function BottomNavigation() {
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    { path: "/", Icon: ClipboardList, label: "Início" },
    { path: "/customers", Icon: Users, label: "Clientes" },
    { path: "/products", Icon: Cookie, label: "Produtos" },
    { path: "/stock", Icon: Package, label: "Estoque" },
    { path: "/orders/history", Icon: History, label: "Histórico" },
  ];

  return (
    <nav className="bottom-nav">
      {navItems.map((item) => {
        const isActive =
          item.path === "/"
            ? location.pathname === "/"
            : location.pathname.startsWith(item.path);
        const IconComponent = item.Icon;
        return (
          <button
            key={item.path}
            className={`bottom-nav-item ${isActive ? "active" : ""}`}
            onClick={() => navigate(item.path)}
          >
            <span className="nav-icon">
              <IconComponent size={20} strokeWidth={isActive ? 2.2 : 1.85} />
            </span>
            <span className="nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
