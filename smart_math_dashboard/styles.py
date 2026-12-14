"""Global QSS — Glassmorphism theme."""

GLOBAL_QSS = """
QWidget#SmartMathDashboard {
    background: transparent;
}

QScrollArea {
    background: transparent;
    border: none;
}

QScrollArea > QWidget > QWidget {
    background: transparent;
}

QLabel {
    color: #f8fafc;
    font-family: "Vazirmatn", "Segoe UI", "Tahoma", sans-serif;
    font-size: 14px;
}

QLabel[role="title"] {
    font-size: 22px;
    font-weight: bold;
    color: #ffffff;
}

QLabel[role="section"] {
    font-size: 16px;
    font-weight: bold;
    color: #e0f2fe;
    margin-top: 8px;
}

QLabel[role="result"] {
    background: rgba(255, 255, 255, 0.22);
    border: 1px solid rgba(255, 255, 255, 0.35);
    border-radius: 16px;
    padding: 14px 18px;
    color: #0f172a;
    font-size: 15px;
    font-weight: 600;
}

QLineEdit, QComboBox {
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.5);
    border-radius: 12px;
    padding: 8px 12px;
    color: #0f172a;
    font-size: 14px;
    min-height: 20px;
}

QLineEdit:focus, QComboBox:focus {
    border: 2px solid #7EC0EE;
}

QPushButton {
    background: qlineargradient(x1:0, y1:0, x2:1, y2:1,
        stop:0 #A8D8F5, stop:1 #5AA8D8);
    color: white;
    border: none;
    border-radius: 14px;
    padding: 10px 16px;
    font-size: 13px;
    font-weight: bold;
    font-family: "Vazirmatn", "Segoe UI", "Tahoma", sans-serif;
}

QPushButton:hover {
    background: qlineargradient(x1:0, y1:0, x2:1, y2:1,
        stop:0 #C8EAFA, stop:1 #7EC0EE);
}

QPushButton:pressed {
    background: #4080C0;
}

QPushButton[role="back"] {
    background: rgba(255, 255, 255, 0.2);
    border: 1px solid rgba(255, 255, 255, 0.45);
    max-width: 140px;
}

QPushButton[role="back"]:hover {
    background: rgba(255, 255, 255, 0.32);
}

QFrame[role="glass"] {
    background: rgba(255, 255, 255, 0.2);
    border: 1px solid rgba(255, 255, 255, 0.35);
    border-radius: 25px;
}

QFrame[role="section-card"] {
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.28);
    border-radius: 20px;
    padding: 4px;
}
"""
