"""Page widgets for each math category."""

from __future__ import annotations

from PyQt5.QtWidgets import (
    QComboBox,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QVBoxLayout,
)

from ..base_widget import BaseMathSubWidget
from .. import math_engine as me


def _warn(parent, msg: str):
    QMessageBox.warning(parent, "خطای ورودی", msg)


class NumberTheoryWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("اعداد اول و کسرها", "🔢", parent)
        self._build()

    def _build(self):
        s1 = self.add_section("گزینه ۱ — ب.م.م / ک.م.م / تجزیه")
        l1 = QVBoxLayout(s1)
        self.nums_input = QLineEdit()
        self.nums_input.setPlaceholderText("مثال: 12, 18, 24")
        l1.addWidget(self.nums_input)
        row = QHBoxLayout()
        for text, slot in (
            ("محاسبه ب.م.م", self._gcd),
            ("محاسبه ک.م.م", self._lcm),
            ("تجزیه به عوامل اول", self._factor),
        ):
            b = QPushButton(text)
            b.clicked.connect(slot)
            row.addWidget(b)
        l1.addLayout(row)
        self.r1 = self.add_result_label(l1)

        s2 = self.add_section("گزینه ۲ — اعداد اول")
        l2 = QVBoxLayout(s2)
        self.prime_input = QLineEdit()
        self.prime_input.setPlaceholderText("یک عدد صحیح")
        l2.addWidget(self.prime_input)
        row2 = QHBoxLayout()
        b1 = QPushButton("نزدیک‌ترین عدد اول")
        b1.clicked.connect(self._nearest_prime)
        b2 = QPushButton("نزدیک‌ترین عدد تقریباً اول")
        b2.clicked.connect(self._nearest_semi)
        row2.addWidget(b1)
        row2.addWidget(b2)
        l2.addLayout(row2)
        self.r2 = self.add_result_label(l2)

        s3 = self.add_section("گزینه ۳ — محاسبه دقیق کسر")
        l3 = QVBoxLayout(s3)
        self.frac_input = QLineEdit()
        self.frac_input.setPlaceholderText("مثال: 1/2 + 1/3")
        l3.addWidget(self.frac_input)
        b3 = QPushButton("محاسبه دقیق کسر")
        b3.clicked.connect(self._frac)
        l3.addWidget(b3)
        self.r3 = self.add_result_label(l3)

    def _gcd(self):
        self.clear_result(self.r1)
        try:
            nums = me.parse_number_list(self.nums_input.text())
            self.set_result(self.r1, f"ب.م.م = {me.gcd_list(nums)}")
        except ValueError as e:
            _warn(self, str(e))

    def _lcm(self):
        self.clear_result(self.r1)
        try:
            nums = me.parse_number_list(self.nums_input.text())
            self.set_result(self.r1, f"ک.م.م = {me.lcm_list(nums)}")
        except ValueError as e:
            _warn(self, str(e))

    def _factor(self):
        self.clear_result(self.r1)
        try:
            nums = me.parse_number_list(self.nums_input.text())
            if len(nums) != 1:
                raise ValueError("برای تجزیه فقط یک عدد وارد کنید.")
            f = me.prime_factors(nums[0])
            self.set_result(self.r1, f"عوامل اول: {' × '.join(map(str, f))}")
        except ValueError as e:
            _warn(self, str(e))

    def _nearest_prime(self):
        self.clear_result(self.r2)
        try:
            n = me.parse_int(self.prime_input.text())
            p = me.nearest_prime(n)
            self.set_result(self.r2, f"نزدیک‌ترین عدد اول به {n}: {p}")
        except ValueError as e:
            _warn(self, str(e))

    def _nearest_semi(self):
        self.clear_result(self.r2)
        try:
            n = me.parse_int(self.prime_input.text())
            p = me.nearest_semiprime(n)
            self.set_result(self.r2, f"نزدیک‌ترین عدد تقریباً اول به {n}: {p}")
        except ValueError as e:
            _warn(self, str(e))

    def _frac(self):
        self.clear_result(self.r3)
        try:
            val = me.evaluate_fraction_expression(self.frac_input.text())
            self.set_result(self.r3, f"نتیجه = {val}  (اعشاری ≈ {float(val):.8g})")
        except (ValueError, ZeroDivisionError) as e:
            _warn(self, str(e) if str(e) else "مخرج صفر نامعتبر است.")


class AlgebraWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("جبر و معادلات", "🧮", parent)
        self._build()

    def _coeff_row(self, layout: QVBoxLayout, labels=("a", "b", "c")):
        row = QHBoxLayout()
        edits = []
        for lb in labels:
            row.addWidget(QLabel(lb))
            e = QLineEdit()
            e.setMaximumWidth(90)
            row.addWidget(e)
            edits.append(e)
        layout.addLayout(row)
        return edits

    def _build(self):
        s1 = self.add_section("معادله خطی  ax + b = c")
        l1 = QVBoxLayout(s1)
        self.lin = self._coeff_row(l1)
        b = QPushButton("حل معادله خطی")
        b.clicked.connect(self._linear)
        l1.addWidget(b)
        self.r1 = self.add_result_label(l1)

        s2 = self.add_section("معادله درجه دوم  ax² + bx + c = 0")
        l2 = QVBoxLayout(s2)
        self.quad = self._coeff_row(l2)
        b2 = QPushButton("حل معادله درجه دوم")
        b2.clicked.connect(self._quadratic)
        l2.addWidget(b2)
        self.r2 = self.add_result_label(l2)

        s3 = self.add_section("تجزیه چندجمله‌ای ax² + bx + c")
        l3 = QVBoxLayout(s3)
        self.fact = self._coeff_row(l3)
        b3 = QPushButton("تجزیه به عوامل جبری")
        b3.clicked.connect(self._factor)
        l3.addWidget(b3)
        self.r3 = self.add_result_label(l3)

    def _linear(self):
        self.clear_result(self.r1)
        try:
            a, b, c = (me.parse_float(e.text()) for e in self.lin)
            x = me.solve_linear(a, b, c)
            self.set_result(self.r1, f"x = {x:.8g}")
        except ValueError as e:
            _warn(self, str(e))

    def _quadratic(self):
        self.clear_result(self.r2)
        try:
            a, b, c = (me.parse_float(e.text()) for e in self.quad)
            self.set_result(self.r2, me.solve_quadratic(a, b, c))
        except ValueError as e:
            _warn(self, str(e))

    def _factor(self):
        self.clear_result(self.r3)
        try:
            a, b, c = (me.parse_float(e.text()) for e in self.fact)
            self.set_result(self.r3, me.factor_polynomial(a, b, c))
        except ValueError as e:
            _warn(self, str(e))


class PythagoreanWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("قضیه فیثاغورس", "📐", parent)
        self._build()

    def _build(self):
        s1 = self.add_section("محاسبه وتر از دو ضلع")
        l1 = QVBoxLayout(s1)
        row = QHBoxLayout()
        self.a1 = QLineEdit()
        self.b1 = QLineEdit()
        for lb, w in (("a", self.a1), ("b", self.b1)):
            row.addWidget(QLabel(lb))
            w.setMaximumWidth(100)
            row.addWidget(w)
        l1.addLayout(row)
        b = QPushButton("محاسبه وتر (c)")
        b.clicked.connect(self._calc_c)
        l1.addWidget(b)
        self.r1 = self.add_result_label(l1)

        s2 = self.add_section("محاسبه ضلع از a و وتر c")
        l2 = QVBoxLayout(s2)
        row2 = QHBoxLayout()
        self.a2 = QLineEdit()
        self.c2 = QLineEdit()
        for lb, w in (("a", self.a2), ("c", self.c2)):
            row2.addWidget(QLabel(lb))
            w.setMaximumWidth(100)
            row2.addWidget(w)
        l2.addLayout(row2)
        b2 = QPushButton("محاسبه ضلع دیگر (b)")
        b2.clicked.connect(self._calc_b)
        l2.addWidget(b2)
        self.r2 = self.add_result_label(l2)

    def _calc_c(self):
        self.clear_result(self.r1)
        try:
            c = me.pythagorean_c(me.parse_float(self.a1.text()), me.parse_float(self.b1.text()))
            self.set_result(self.r1, f"c = {c:.8g}")
        except ValueError as e:
            _warn(self, str(e))

    def _calc_b(self):
        self.clear_result(self.r2)
        try:
            b = me.pythagorean_b(me.parse_float(self.a2.text()), me.parse_float(self.c2.text()))
            self.set_result(self.r2, f"b = {b:.8g}")
        except ValueError as e:
            _warn(self, str(e))


class ProbabilityWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("احتمال و ترکیبیات", "🎲", parent)
        self._build()

    def _build(self):
        s1 = self.add_section("احتمال ساده")
        l1 = QVBoxLayout(s1)
        row = QHBoxLayout()
        self.fav = QLineEdit()
        self.tot = QLineEdit()
        for lb, w in (("مطلوب", self.fav), ("کل", self.tot)):
            row.addWidget(QLabel(lb))
            w.setMaximumWidth(100)
            row.addWidget(w)
        l1.addLayout(row)
        b = QPushButton("محاسبه احتمال (درصد)")
        b.clicked.connect(self._prob)
        l1.addWidget(b)
        self.r1 = self.add_result_label(l1)

        s2 = self.add_section("ترکیب و جایگشت")
        l2 = QVBoxLayout(s2)
        row2 = QHBoxLayout()
        self.n_in = QLineEdit()
        self.r_in = QLineEdit()
        for lb, w in (("n", self.n_in), ("r", self.r_in)):
            row2.addWidget(QLabel(lb))
            w.setMaximumWidth(100)
            row2.addWidget(w)
        l2.addLayout(row2)
        rowb = QHBoxLayout()
        b1 = QPushButton("محاسبه ترکیب (nCr)")
        b1.clicked.connect(self._comb)
        b2 = QPushButton("محاسبه جایگشت (nPr)")
        b2.clicked.connect(self._perm)
        rowb.addWidget(b1)
        rowb.addWidget(b2)
        l2.addLayout(rowb)
        self.r2 = self.add_result_label(l2)

        s3 = self.add_section("اجتماع احتمالات")
        l3 = QVBoxLayout(s3)
        row3 = QHBoxLayout()
        self.pa = QLineEdit()
        self.pb = QLineEdit()
        self.pab = QLineEdit()
        for lb, w in (("P(A)", self.pa), ("P(B)", self.pb), ("P(A∩B)", self.pab)):
            row3.addWidget(QLabel(lb))
            w.setMaximumWidth(90)
            row3.addWidget(w)
        l3.addLayout(row3)
        b3 = QPushButton("محاسبه P(A∪B)")
        b3.clicked.connect(self._union)
        l3.addWidget(b3)
        self.r3 = self.add_result_label(l3)

    def _prob(self):
        self.clear_result(self.r1)
        try:
            self.set_result(
                self.r1,
                me.simple_probability(me.parse_int(self.fav.text()), me.parse_int(self.tot.text())),
            )
        except ValueError as e:
            _warn(self, str(e))

    def _comb(self):
        self.clear_result(self.r2)
        try:
            v = me.combination(me.parse_int(self.n_in.text()), me.parse_int(self.r_in.text()))
            self.set_result(self.r2, f"nCr = {v}")
        except ValueError as e:
            _warn(self, str(e))

    def _perm(self):
        self.clear_result(self.r2)
        try:
            v = me.permutation(me.parse_int(self.n_in.text()), me.parse_int(self.r_in.text()))
            self.set_result(self.r2, f"nPr = {v}")
        except ValueError as e:
            _warn(self, str(e))

    def _union(self):
        self.clear_result(self.r3)
        try:
            self.set_result(
                self.r3,
                me.union_probability(
                    me.parse_float(self.pa.text()),
                    me.parse_float(self.pb.text()),
                    me.parse_float(self.pab.text()),
                ),
            )
        except ValueError as e:
            _warn(self, str(e))


class VectorsWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("بردارها و هندسه", "📍", parent)
        self._build()

    def _vec(self):
        return (
            me.parse_float(self.x1.text()),
            me.parse_float(self.y1.text()),
        ), (
            me.parse_float(self.x2.text()),
            me.parse_float(self.y2.text()),
        )

    def _build(self):
        s = self.add_section("عملیات برداری")
        lay = QVBoxLayout(s)
        grid = QGridLayout()
        self.x1 = QLineEdit()
        self.y1 = QLineEdit()
        self.x2 = QLineEdit()
        self.y2 = QLineEdit()
        self.k = QLineEdit()
        fields = [
            ("x₁", self.x1), ("y₁", self.y1),
            ("x₂", self.x2), ("y₂", self.y2), ("k", self.k),
        ]
        for i, (lb, w) in enumerate(fields):
            grid.addWidget(QLabel(lb), i // 3, (i % 3) * 2)
            w.setMaximumWidth(100)
            grid.addWidget(w, i // 3, (i % 3) * 2 + 1)
        lay.addLayout(grid)

        buttons = [
            ("جمع برداری", self._add),
            ("تفاضل", self._sub),
            ("اندازه‌ها", self._mags),
            ("ضرب داخلی", self._dot),
            ("زاویه بین (درجه)", self._angle),
            ("ضرب در اسکالر k", self._scale),
            ("بردار واحد", self._unit),
            ("تصویر v₁ بر v₂", self._proj),
            ("مساحت متوازی‌الاضلاع", self._area),
            ("بررسی عمود بودن", self._perp),
            ("بررسی موازی بودن", self._para),
        ]
        row = None
        for i, (text, slot) in enumerate(buttons):
            b = QPushButton(text)
            b.clicked.connect(slot)
            if i % 2 == 0:
                row = QHBoxLayout()
                lay.addLayout(row)
            row.addWidget(b)
        self.r = self.add_result_label(lay)

    def _add(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            a = me.vector_add(v1, v2)
            self.set_result(self.r, f"v₁ + v₂ = ({a[0]:.6g}, {a[1]:.6g})")
        except ValueError as e:
            _warn(self, str(e))

    def _sub(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            a = me.vector_sub(v1, v2)
            self.set_result(self.r, f"v₁ − v₂ = ({a[0]:.6g}, {a[1]:.6g})")
        except ValueError as e:
            _warn(self, str(e))

    def _mags(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            self.set_result(
                self.r,
                f"|v₁| = {me.vector_mag(v1):.6g}  ،  |v₂| = {me.vector_mag(v2):.6g}",
            )
        except ValueError as e:
            _warn(self, str(e))

    def _dot(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            self.set_result(self.r, f"v₁ · v₂ = {me.dot_product(v1, v2):.6g}")
        except ValueError as e:
            _warn(self, str(e))

    def _angle(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            self.set_result(self.r, f"زاویه = {me.angle_degrees(v1, v2):.4f}°")
        except ValueError as e:
            _warn(self, str(e))

    def _scale(self):
        self.clear_result(self.r)
        try:
            v1, _ = self._vec()
            k = me.parse_float(self.k.text())
            s = me.scale_vector(v1, k)
            self.set_result(self.r, f"k·v₁ = ({s[0]:.6g}, {s[1]:.6g})")
        except ValueError as e:
            _warn(self, str(e))

    def _unit(self):
        self.clear_result(self.r)
        try:
            v1, _ = self._vec()
            u = me.unit_vector(v1)
            self.set_result(self.r, f"واحد v₁ = ({u[0]:.6g}, {u[1]:.6g})")
        except ValueError as e:
            _warn(self, str(e))

    def _proj(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            p = me.project_v1_on_v2(v1, v2)
            self.set_result(self.r, f"تصویر v₁ بر v₂ = ({p[0]:.6g}, {p[1]:.6g})")
        except ValueError as e:
            _warn(self, str(e))

    def _area(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            self.set_result(self.r, f"مساحت = {me.parallelogram_area(v1, v2):.6g}")
        except ValueError as e:
            _warn(self, str(e))

    def _perp(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            ok = me.are_perpendicular(v1, v2)
            self.set_result(self.r, "بردارها عمود بر هم هستند ✓" if ok else "بردارها عمود نیستند.")
        except ValueError as e:
            _warn(self, str(e))

    def _para(self):
        self.clear_result(self.r)
        try:
            v1, v2 = self._vec()
            ok = me.are_parallel(v1, v2)
            self.set_result(self.r, "بردارها موازی هستند ✓" if ok else "بردارها موازی نیستند.")
        except ValueError as e:
            _warn(self, str(e))


class TriangleCircleWidget(BaseMathSubWidget):
    def __init__(self, parent=None):
        super().__init__("هندسه مثلث و دایره", "⚛️", parent)
        self._build()

    def _build(self):
        s1 = self.add_section("مثلث")
        l1 = QVBoxLayout(s1)
        row = QHBoxLayout()
        self.ta = QLineEdit()
        self.tb = QLineEdit()
        self.tc = QLineEdit()
        for lb, w in (("a", self.ta), ("b", self.tb), ("c", self.tc)):
            row.addWidget(QLabel(lb))
            w.setMaximumWidth(90)
            row.addWidget(w)
        l1.addLayout(row)
        rowb = QHBoxLayout()
        b1 = QPushButton("بررسی وجود مثلث")
        b1.clicked.connect(self._triangle_ok)
        b2 = QPushButton("تعیین نوع مثلث")
        b2.clicked.connect(self._triangle_type)
        rowb.addWidget(b1)
        rowb.addWidget(b2)
        l1.addLayout(rowb)
        self.r1 = self.add_result_label(l1)

        s2 = self.add_section("دایره")
        l2 = QVBoxLayout(s2)
        self.mode = QComboBox()
        self.mode.addItems([
            "زاویه مرکزی → محاطی",
            "زاویه محاطی → مرکزی",
            "طول کمان (شعاع + زاویه مرکزی)",
        ])
        l2.addWidget(self.mode)
        row2 = QHBoxLayout()
        self.v1 = QLineEdit()
        self.v2 = QLineEdit()
        row2.addWidget(QLabel("مقدار ۱"))
        self.v1.setMaximumWidth(100)
        row2.addWidget(self.v1)
        row2.addWidget(QLabel("مقدار ۲"))
        self.v2.setMaximumWidth(100)
        row2.addWidget(self.v2)
        l2.addLayout(row2)
        b = QPushButton("محاسبه")
        b.clicked.connect(self._circle)
        l2.addWidget(b)
        self.r2 = self.add_result_label(l2)

    def _sides(self):
        return (
            me.parse_float(self.ta.text()),
            me.parse_float(self.tb.text()),
            me.parse_float(self.tc.text()),
        )

    def _triangle_ok(self):
        self.clear_result(self.r1)
        try:
            a, b, c = self._sides()
            ok = me.can_form_triangle(a, b, c)
            self.set_result(
                self.r1,
                "این اضلاع می‌توانند مثلث بسازند ✓" if ok else "با این اضلاع مثلث تشکیل نمی‌شود.",
            )
        except ValueError as e:
            _warn(self, str(e))

    def _triangle_type(self):
        self.clear_result(self.r1)
        try:
            a, b, c = self._sides()
            self.set_result(self.r1, me.triangle_type(a, b, c))
        except ValueError as e:
            _warn(self, str(e))

    def _circle(self):
        self.clear_result(self.r2)
        try:
            mode = self.mode.currentIndex()
            if mode == 0:
                ang = me.parse_float(self.v1.text())
                self.set_result(self.r2, f"زاویه محاطی = {me.central_to_inscribed(ang):.6g}°")
            elif mode == 1:
                ang = me.parse_float(self.v1.text())
                self.set_result(self.r2, f"زاویه مرکزی = {me.inscribed_to_central(ang):.6g}°")
            else:
                r = me.parse_float(self.v1.text())
                ang = me.parse_float(self.v2.text())
                self.set_result(self.r2, f"طول کمان = {me.arc_length(r, ang):.6g}")
        except ValueError as e:
            _warn(self, str(e))
