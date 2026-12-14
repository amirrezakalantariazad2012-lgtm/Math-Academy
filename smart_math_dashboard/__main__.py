"""Standalone demo: python -m smart_math_dashboard"""

import sys

from PyQt5.QtWidgets import QApplication

from .dashboard import SmartMathDashboard


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("SmartMathDashboard")
    window = SmartMathDashboard()
    window.resize(1100, 720)
    window.show()
    sys.exit(app.exec_())


if __name__ == "__main__":
    main()
