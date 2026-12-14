"""Base class for internal math pages."""

from __future__ import annotations

from PyQt5.QtCore import Qt, pyqtSignal
from PyQt5.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)


class BaseMathSubWidget(QWidget):
    back_requested = pyqtSignal()

    def __init__(self, title: str, emoji: str, parent=None):
        super().__init__(parent)
        self._title = title
        self._emoji = emoji
        self._build_ui()

    def _build_ui(self):
        outer = QVBoxLayout(self)
        outer.setContentsMargins(24, 20, 24, 24)
        outer.setSpacing(16)

        header = QHBoxLayout()
        back_btn = QPushButton("🔙 بازگشت")
        back_btn.setProperty("role", "back")
        back_btn.setCursor(Qt.PointingHandCursor)
        back_btn.clicked.connect(self.back_requested.emit)
        header.addWidget(back_btn, 0, Qt.AlignLeft)
        header.addStretch()

        title_lbl = QLabel(f"{self._emoji}  {self._title}")
        title_lbl.setProperty("role", "title")
        title_lbl.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        header.addWidget(title_lbl, 0, Qt.AlignRight)
        outer.addLayout(header)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        body = QWidget()
        self.content_layout = QVBoxLayout(body)
        self.content_layout.setSpacing(14)
        self.content_layout.setContentsMargins(4, 4, 4, 12)
        scroll.setWidget(body)
        outer.addWidget(scroll, 1)

    def add_section(self, title: str) -> QFrame:
        frame = QFrame()
        frame.setProperty("role", "section-card")
        lay = QVBoxLayout(frame)
        lay.setSpacing(10)
        lay.setContentsMargins(16, 14, 16, 14)
        if title:
            lbl = QLabel(title)
            lbl.setProperty("role", "section")
            lay.addWidget(lbl)
        self.content_layout.addWidget(frame)
        return frame

    def add_result_label(self, parent_layout: QVBoxLayout) -> QLabel:
        lbl = QLabel("نتیجه اینجا نمایش داده می‌شود.")
        lbl.setProperty("role", "result")
        lbl.setWordWrap(True)
        lbl.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        parent_layout.addWidget(lbl)
        return lbl

    @staticmethod
    def set_result(label: QLabel, text: str):
        label.setText(text)

    @staticmethod
    def clear_result(label: QLabel):
        label.setText("")
