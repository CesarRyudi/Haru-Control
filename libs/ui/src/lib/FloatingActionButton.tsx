import { ReactNode, useState } from "react";
import "./FloatingActionButton.css";

interface MenuItem {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}

interface FloatingActionButtonProps {
  menuItems?: MenuItem[];
  onClick?: () => void;
  icon?: ReactNode;
}

export function FloatingActionButton({ menuItems, onClick, icon = "＋" }: FloatingActionButtonProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className={`fab-container ${isOpen ? "fab-open" : ""}`}>
      {isOpen && menuItems && (
        <div className="fab-menu">
          {menuItems.map((item, index) => (
            <button
              key={index}
              className="fab-menu-item"
              onClick={() => {
                item.onClick();
                setIsOpen(false);
              }}
            >
              <span className="fab-icon">{item.icon}</span>
              <span className="fab-label">{item.label}</span>
            </button>
          ))}
        </div>
      )}
      <button
        className={`fab-button ${onClick ? "fab-single-action" : ""}`}
        onClick={() => {
          if (onClick) {
            onClick();
          } else {
            setIsOpen(!isOpen);
          }
        }}
        aria-label="Menu de navegação"
      >
        {onClick ? icon : (isOpen ? "✕" : "☰")}
      </button>
    </div>
  );
}
