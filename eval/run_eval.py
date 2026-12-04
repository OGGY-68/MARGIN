import asyncio
import json
import os
import sys

# Ensure backend is in python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from app.verify import verify_step, verify_single_line

def run_eval():
    eval_file = os.path.join(os.path.dirname(__file__), "test_problems.json")
    with open(eval_file, "r", encoding="utf-8") as f:
        problems = json.load(f)

    total_lines = 0
    parsed_lines = 0
    total_steps = 0
    passed_steps = 0

    print("=" * 64)
    print(f"MARGIN EVALUATION SUITE ({len(problems)} Problems: Verifier & Parsing)")
    print("=" * 64)

    for prob in problems:
        lines = prob["lines"]
        prob_type = prob["type"]
        print(f"\n[{prob['id']}] {prob['name']} ({prob_type})")

        for line in lines:
            total_lines += 1
            if verify_single_line(line):
                parsed_lines += 1

        for i in range(1, len(lines)):
            total_steps += 1
            prev_l = lines[i - 1]
            curr_l = lines[i]
            status, note = verify_step(prev_l, curr_l)

            if prob_type in ("correct", "messy"):
                expected = "valid"
            elif prob_type == "planted_mistake":
                expected = "invalid"
            elif prob_type == "planted_mistake_step_2":
                expected = "valid" if i == 1 else "invalid"
            else:
                expected = "valid"

            is_match = (status == expected)
            if is_match:
                passed_steps += 1

            icon = "PASS" if is_match else "FAIL"
            print(f"  [{icon}] Step {i}: '{prev_l}' -> '{curr_l}' => {status} (expected={expected}, note={note})")

    parse_acc = (parsed_lines / total_lines) * 100 if total_lines else 0
    verify_acc = (passed_steps / total_steps) * 100 if total_steps else 0
    print("\n" + "=" * 64)
    print(f"PARSE ACCURACY:        {parse_acc:.1f}% ({parsed_lines}/{total_lines} lines)")
    print(f"VERIFICATION ACCURACY: {verify_acc:.1f}% ({passed_steps}/{total_steps} steps)")
    print("=" * 64)

if __name__ == "__main__":
    run_eval()
