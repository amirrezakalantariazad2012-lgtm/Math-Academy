"""SmartMathDashboard — main stacked widget shell."""

from __future__ import annotations

from typing import List, Tuple

from PyQt5.QtCore import QEasingCurve, Qt, QPropertyAnimation
from PyQt5.QtGui import QColor, QLinearGradient, QPainter
from PyQt5.QtWidgets import (
    QGridLayout,
    QGraphicsOpacityEffect,
    QLabel,
    QScrollArea,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from .base_widget import BaseMathSubWidget
from .cards import GlassCard
from .pages import (
    AlgebraWidget,
    NumberTheoryWidget,
    ProbabilityWidget,
    PythagoreanWidget,
    TriangleCircleWidget,
    VectorsWidget,
)
from .styles import GLOBAL_QSS

CARD_DATA: List[dict] = [
    {
        "title": "اعداد اول و کسرها",
        "emoji": "🔢",
        "description": "ب.م.م، ک.م.م، عوامل اول و کسرهای دقیق",
    },
    {
        "title": "جبر و معادلات",
        "emoji": "🧮",
        "description": "معادلات خطی و درجه دوم و تجزیه جبری",
    },
    {
        "title": "قضیه فیثاغورس",
        "emoji": "📐",
        "description": "محاسبه وتر و اضلاع مثلث قائم",
    },
    {
        "title": "احتمال و ترکیبیات",
        "emoji": "🎲",
        "description": "احتمال، ترکیب، جایگشت و اجتماع",
    },
    {
        "title": "بردارها و هندسه",
        "emoji": "📍",
        "description": "جمع، ضرب داخلی، زاویه و تصویر بردار",
    },
    {
        "title": "هندسه مثلث و دایره",
        "emoji": "⚛️",
        "description": "نوع مثلث و زوایا و کمان دایره",
    },
]

PAGE_FACTORIES = [
    NumberTheoryWidget,
    AlgebraWidget,
    PythagoreanWidget,
    ProbabilityWidget,
    VectorsWidget,
    TriangleCircleWidget,
]


class _GradientBackground(QWidget):
  """Sky-blue gradient backdrop."""

  def paintEvent(self, event):
      painter = QPainter(self)
      grad = QLinearGradient(0, 0, self.width(), self.height())
      grad.setColorAt(0.0, QColor("#C8EAFA"))
      grad.setColorAt(0.45, QColor("#7EC0EE"))
      grad.setColorAt(1.0, QColor("#5AA8D8"))
      painter.fillRect(self.rect(), grad)


class SmartMathDashboard(QWidget):
    """Stacked math toolkit dashboard with glass cards."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setObjectName("SmartMathDashboard")
        self.setWindowTitle("Smart Math Dashboard")
        self.setMinimumSize(960, 640)
        self.setStyleSheet(GLOBAL_QSS)
        self.setLayoutDirection(Qt.RightToLeft)

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)

        self._bg = _GradientBackground()
        stack_host = QWidget()
        bg_layout = QVBoxLayout(stack_host)
        bg_layout.setContentsMargins(0, 0, 0, 0)

        self._stack = QStackedWidget()
        bg_layout.addWidget(self._stack)

        root_bg = QVBoxLayout(self._bg)
        root_bg.setContentsMargins(0, 0, 0, 0)
        root_bg.addWidget(stack_host)
        root.addWidget(self._bg)

        self._home = self._build_home()
        self._stack.addWidget(self._home)

        self._pages: List[BaseMathSubWidget] = []
        for factory in PAGE_FACTORIES:
            page = factory()
            page.back_requested.connect(self._go_home_animated)
            self._pages.append(page)
            self._stack.addWidget(page)

        self._fade_anim: QPropertyAnimation | None = None

    def showEvent(self, event):
        super().showEvent(event)
        self._ensure_opacity(self._home).setOpacity(1.0)

    def _build_home(self) -> QWidget:
        home = QWidget()
        layout = QVBoxLayout(home)
        layout.setContentsMargins(28, 28, 28, 28)
        layout.setSpacing(18)

        header = QLabel("داشبورد ریاضی هوشمند")
        header.setProperty("role", "title")
        header.setAlignment(Qt.AlignCenter)
        layout.addWidget(header)

        sub = QLabel("یکی از دسته‌ها را انتخاب کنید")
        sub.setAlignment(Qt.AlignCenter)
        sub.setStyleSheet("color: rgba(255,255,255,0.9); font-size: 14px;")
        layout.addWidget(sub)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QScrollArea.NoFrame)
        inner = QWidget()
        grid = QGridLayout(inner)
        grid.setSpacing(20)
        grid.setContentsMargins(8, 8, 8, 8)

        for i, data in enumerate(CARD_DATA):
            card = GlassCard(data["emoji"], data["title"], data["description"])
            card.clicked.connect(lambda idx=i: self._open_page_animated(idx + 1))
            grid.addWidget(card, i // 3, i % 3)

        scroll.setWidget(inner)
        layout.addWidget(scroll, 1)
        return home

    def _ensure_opacity(self, widget: QWidget) -> QGraphicsOpacityEffect:
        effect = widget.graphicsEffect()
        if isinstance(effect, QGraphicsOpacityEffect):
            return effect
        eff = QGraphicsOpacityEffect(widget)
        widget.setGraphicsEffect(eff)
        return eff

    def _fade(self, widget: QWidget, start: float, end: float, duration: int, finished=None):
        if self._fade_anim:
            self._fade_anim.stop()
        eff = self._ensure_opacity(widget)
        eff.setOpacity(start)
        anim = QPropertyAnimation(eff, b"opacity", self)
        anim.setDuration(duration)
        anim.setStartValue(start)
        anim.setEndValue(end)
        anim.setEasingCurve(QEasingCurve.InOutQuad)
        if finished:
            anim.finished.connect(finished)
        anim.start()
        self._fade_anim = anim

    def _open_page_animated(self, index: int):
        target = self._stack.widget(index)
        current = self._stack.currentWidget()

        def show_target():
            self._stack.setCurrentIndex(index)
            self._fade(target, 0.0, 1.0, 320)

        self._fade(current, 1.0, 0.0, 280, show_target)

    def _go_home_animated(self):
        home = self._home
        current = self._stack.currentWidget()

        def show_home():
            self._stack.setCurrentWidget(home)
            self._fade(home, 0.0, 1.0, 320)

        self._fade(current, 1.0, 0.0, 280, show_home)
