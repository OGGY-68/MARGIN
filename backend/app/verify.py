import re
from typing import Tuple, Optional, List
import sympy as sp
from sympy.parsing.sympy_parser import (
    parse_expr,
    standard_transformations,
    implicit_multiplication_application,
    convert_xor
)

TRANSFORMATIONS = standard_transformations + (
    implicit_multiplication_application,
    convert_xor
)

def safe_parse(expr_str: str):
    if not expr_str or not expr_str.strip():
        return None
    cleaned = expr_str.strip()
    cleaned = (
        cleaned.replace("–", "-")
        .replace("—", "-")
        .replace("−", "-")
        .replace("×", "*")
        .replace("·", "*")
        .replace("÷", "/")
        .replace("²", "**2")
        .replace("³", "**3")
    )
    try:
        if "=" in cleaned:
            parts = cleaned.split("=")
            if len(parts) == 2:
                lhs = parse_expr(parts[0], transformations=TRANSFORMATIONS)
                rhs = parse_expr(parts[1], transformations=TRANSFORMATIONS)
                return sp.Eq(lhs, rhs, evaluate=False)
        return parse_expr(cleaned, transformations=TRANSFORMATIONS)
    except Exception:
        return None

def verify_equality_line(expr_str: str) -> Tuple[str, Optional[str]]:
    """
    Check a standalone line for obvious arithmetic/identity falsehoods (e.g. '2 + 3 = 6').
    If it contains free variables (like '2*x + 4 = 10'), it is a valid equation premise.
    """
    obj = safe_parse(expr_str)
    if obj is None:
        return ("unverified", "parse_failure")
    if isinstance(obj, sp.Eq) and len(obj.free_symbols) == 0:
        try:
            diff = sp.simplify(obj.lhs - obj.rhs)
            if diff == 0:
                return ("valid", None)
            return ("invalid", "arithmetic_error")
        except Exception:
            return ("unverified", "computation_error")
    return ("valid", None)

def verify_step(prev_str: str, curr_str: str) -> Tuple[str, Optional[str]]:
    """
    Verifies step from prev_str to curr_str.
    Returns: (status: 'valid' | 'invalid' | 'unverified', error_tag)
    """
    prev_obj = safe_parse(prev_str)
    curr_obj = safe_parse(curr_str)

    if prev_obj is None or curr_obj is None:
        return ("unverified", "parse_failure")

    try:
        # Case 1: Both are equations
        if isinstance(prev_obj, sp.Eq) and isinstance(curr_obj, sp.Eq):
            free_symbols = list(prev_obj.free_symbols.union(curr_obj.free_symbols))
            diff_prev = sp.simplify(prev_obj.lhs - prev_obj.rhs)
            diff_curr = sp.simplify(curr_obj.lhs - curr_obj.rhs)

            if sp.simplify(diff_prev - diff_curr) == 0 or sp.simplify(diff_prev + diff_curr) == 0:
                return ("valid", None)

            if len(free_symbols) == 1:
                var = free_symbols[0]
                try:
                    prev_sol = sp.solve(prev_obj, var)
                    curr_sol = sp.solve(curr_obj, var)
                except Exception:
                    return ("unverified", "solve_unsupported")

                if prev_sol and curr_sol:
                    if set(prev_sol) == set(curr_sol):
                        return ("valid", None)
                    return ("invalid", "algebraic_or_sign_error")
                if bool(prev_sol) != bool(curr_sol):
                    return ("invalid", "algebraic_or_sign_error")
                return ("unverified", "empty_solution_set")
            else:
                try:
                    ratio = sp.simplify(diff_curr / diff_prev)
                    if ratio.is_number and ratio != 0:
                        return ("valid", None)
                except Exception:
                    pass
                return ("invalid", "equation_step_mismatch")

        # Case 2: Both are expressions
        if not isinstance(prev_obj, sp.Eq) and not isinstance(curr_obj, sp.Eq):
            # Support Integral(...) / integrate(...) evaluation
            prev_eval = prev_obj.doit() if hasattr(prev_obj, "doit") else prev_obj
            curr_eval = curr_obj.doit() if hasattr(curr_obj, "doit") else curr_obj

            diff = sp.simplify(prev_eval - curr_eval)
            if diff == 0:
                return ("valid", None)

            free = list(prev_obj.free_symbols)
            if free:
                var = free[0]
                # Derivative relationship: curr == diff(prev)
                d = sp.diff(prev_obj, var)
                if sp.simplify(d - curr_obj) == 0:
                    return ("valid", None)

                # Integral relationship: diff(curr) == prev (allows + C constant)
                if "integrate" in prev_str.lower() or "integral" in prev_str.lower():
                    d_curr = sp.diff(curr_obj.subs(sp.Symbol("C"), 0), var)
                    if sp.simplify(d_curr - prev_eval) == 0:
                        return ("valid", None)

            # Check sign error specifically: prev + curr == 0
            if sp.simplify(prev_eval + curr_eval) == 0:
                return ("invalid", "sign_error")

            return ("invalid", "arithmetic_or_power_rule_error")

        return ("unverified", "type_mismatch")
    except Exception as e:
        return ("unverified", f"computation_error: {str(e)}")

def verify_single_line(line_str: str) -> bool:
    parsed = safe_parse(line_str)
    return parsed is not None

def suggest_next_step(expr_str: str) -> Optional[str]:
    """Compute a SymPy-verified next step for equations or expressions."""
    obj = safe_parse(expr_str)
    if obj is None:
        return None
    try:
        if isinstance(obj, sp.Eq):
            free = list(obj.free_symbols)
            if len(free) == 1:
                var = free[0]
                sols = sp.solve(obj, var)
                if len(sols) == 1:
                    # Check if already isolated (e.g. 2*x + 4 = 10 -> 2*x = 6 -> x = 3)
                    lhs = obj.lhs
                    rhs = obj.rhs
                    if lhs != var and lhs.is_Add:
                        # Isolate variable term first if constant exists on LHS
                        const_terms = [t for t in lhs.as_ordered_terms() if not t.has(var)]
                        if const_terms:
                            var_part = sp.simplify(lhs - sum(const_terms))
                            new_rhs = sp.simplify(rhs - sum(const_terms))
                            return f"{var_part} = {new_rhs}"
                    return f"{var} = {sols[0]}"
                if len(sols) > 1:
                    factored = sp.factor(obj.lhs - obj.rhs)
                    if factored != (obj.lhs - obj.rhs):
                        return f"{factored} = 0"
                    return ", ".join(f"{var} = {s}" for s in sols)
        else:
            simplified = sp.simplify(obj)
            if simplified != obj:
                return str(simplified)
            factored = sp.factor(obj)
            if factored != obj:
                return str(factored)
    except Exception:
        return None
    return None

def analyze_plot_features(expr_str: str) -> Tuple[List[str], Optional[str]]:
    """Use SymPy to compute exact real roots and critical vertex for an expression."""
    obj = safe_parse(expr_str)
    if obj is None:
        return ([], None)
    if isinstance(obj, sp.Eq):
        obj = obj.lhs - obj.rhs
    free = list(obj.free_symbols)
    if not free:
        return ([], None)
    var = free[0]
    roots_out: List[str] = []
    vertex_out: Optional[str] = None
    try:
        sols = sp.solve(obj, var)
        for s in sols:
            if s.is_real is not False:
                try:
                    val = float(s.evalf())
                    roots_out.append(f"({val:g}, 0)")
                except Exception:
                    pass
    except Exception:
        pass
    try:
        deriv = sp.diff(obj, var)
        crit = sp.solve(deriv, var)
        for c in crit:
            if c.is_real is not False:
                try:
                    xv = float(c.evalf())
                    yv = float(obj.subs(var, c).evalf())
                    vertex_out = f"({xv:g}, {yv:g})"
                    break
                except Exception:
                    pass
    except Exception:
        pass
    return (roots_out, vertex_out)
