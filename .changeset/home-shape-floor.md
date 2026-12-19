---
"@mark1russell7/conventions": patch
---

The rule `home-shape` does not examine a home body with fewer than 2 keywords and operators, because such a body matches almost any code. The new option `floor` sets this smallest weight. The rule also does not examine the bodies of the packages of the repository. A sweep over 16 repositories gave the floor: from the weight 2, 65% of the matches were real copies, and under it 5%.
