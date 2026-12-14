"""Category cards — glass style with hover/click animations."""

from __future__ import annotations

from PyQt5.QtCore import (
    QEasingCurve,
    QSize,
    Qt,
    QParallelAnimationGroup,
    QPropertyAnimation,
    pyqtSignal,
)
from PyQt5.QtGui import QColor
from PyQt5.QtWidgets import QFrame, QGraphicsDropShadowEffect, QLabel, QVBoxLayout


class GlassCard(QFrame):
    clicked = pyqtSignal()

    def __init__(self, emoji: str, title: str, description: str, parent=None):
        super().__init__(parent)
        self.setProperty("role", "glass")
        self.setCursor(Qt.PointingHandCursor)
        self._base_w, self._base_h = 200, 188
        self.setMinimumSize(self._base_w, self._base_h)

        self._shadow = QGraphicsDropShadowEffect(self)
        self._shadow.setBlurRadius(12)
        self._shadow.setOffset(0, 5)
        self._shadow.setColor(QColor(15, 23, 42, 100))
        self.setGraphicsEffect(self._shadow)

        layout = QVBoxLayout(self)
        layout.setAlignment(Qt.AlignCenter)
        layout.setSpacing(6)
        layout.setContentsMargins(16, 20, 16, 16)

        emoji_lbl = QLabel(emoji)
        emoji_lbl.setAlignment(Qt.AlignCenter)
        emoji_lbl.setStyleSheet("font-size: 38px; background: transparent; border: none; color: white;")
        layout.addWidget(emoji_lbl)

        title_lbl = QLabel(title)
        title_lbl.setAlignment(Qt.AlignCenter)
        title_lbl.setWordWrap(True)
        title_lbl.setStyleSheet(
            "color: white; font-size: 17px; font-weight: bold; background: transparent; border: none;"
        )
        layout.addWidget(title_lbl)

        desc_lbl = QLabel(description)
        desc_lbl.setAlignment(Qt.AlignCenter)
        desc_lbl.setWordWrap(True)
        desc_lbl.setStyleSheet(
            "color: rgba(248,250,252,0.88); font-size: 12px; background: transparent; border: none;"
        )
        layout.addWidget(desc_lbl)

    def _animate_size(self, factor: float, shadow: float, ms: int = 200):
        group = QParallelAnimationGroup(self)
        w_anim = QPropertyAnimation(self, b"minimumWidth")
        w_anim.setDuration(ms)
        w_anim.setEndValue(int(self._base_w * factor))
        w_anim.setEasingCurve(QEasingCurve.OutCubic)
        h_anim = QPropertyAnimation(self, b"minimumHeight")
        h_anim.setDuration(ms)
        h_anim.setEndValue(int(self._base_h * factor))
        h_anim.setEasingCurve(QEasingCurve.OutCubic)
        group.addAnimation(w_anim)
        group.addAnimation(h_anim)
        self._shadow.setBlurRadius(shadow)
        group.start()
        self._anim = group

    def enterEvent(self, event):
        self._animate_size(1.05, 26)
        super().enterEvent(event)

    def leaveEvent(self, event):
        self._animate_size(1.0, 12)
        super().leaveEvent(event)

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.LeftButton and self.rect().contains(event.pos()):
            self._animate_click()
        super().mouseReleaseEvent(event)

    def _animate_click(self):
        down = QParallelAnimationGroup(self)
        w1 = QPropertyAnimation(self, b"minimumWidth")
        w1.setDuration(70)
        w1.setEndValue(int(self._base_w * 0.95))
        h1 = QPropertyAnimation(self, b"minimumHeight")
        h1.setDuration(70)
        h1.setEndValue(int(self._base_h * 0.95))
        down.addAnimation(w1)
        down.addAnimation(h1)

        def bounce_back():
            factor = 1.05 if self.underMouse() else 1.0
            self._animate_size(factor, 26 if factor > 1 else 12, 140)
            self.clicked.emit()

        down.finished.connect(bounce_back)
        down.start()
