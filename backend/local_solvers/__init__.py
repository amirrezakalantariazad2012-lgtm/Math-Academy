"""راند ۳۸ — موتور حل الگوریتمی محلی (Local Algorithm Engine)

معماری:
    GradeSolver (پیکربندیِ هر پایه، بدون تکرار کد)
        └── Engines: Arithmetic / Equation / Geometry / Percent / Sequence / Proof

قانون ضد نشت پایه: هر پایه فقط CAPABILITIES خودش را دارد؛ مبحث خارج از
سرفصل پایه اصلاً به موتور داده نمی‌شود و پایهٔ نامعتبر ValueError می‌دهد.
"""
from backend.local_solvers.engines import (  # noqa: F401
    ArithmeticEngine,
    EquationEngine,
    GeometryEngine,
    PercentEngine,
    ProofEngine,
    SequenceEngine,
    build_result,
    get_solver,
    solve_locally,
)
