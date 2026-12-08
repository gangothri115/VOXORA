import importlib.util, pathlib, unittest

# Load the module by path so this test needs no third-party packages.
_spec = importlib.util.spec_from_file_location(
    "privacy_policy", pathlib.Path(__file__).parent.parent / "app/services/privacy_policy.py")
pp = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pp)
d = pp.decide_incoming


class PolicyTests(unittest.TestCase):
    def test_allow_all_rings_everyone_normally(self):
        for pri, em in [(0, 0), (1, 0), (0, 1)]:
            r = d("allow_all", False, bool(pri), bool(em))
            self.assertEqual((r.silent, r.suppressed), (False, False))

    def test_unknown_mode_falls_back_to_normal(self):
        self.assertFalse(d("garbage", False, False, False).silent)

    def test_priority_emergency_only(self):
        self.assertTrue(d("priority_emergency", False, False, False).suppressed)
        self.assertFalse(d("priority_emergency", False, True, False).silent)
        self.assertFalse(d("priority_emergency", False, False, True).silent)

    def test_emergency_only_does_not_treat_priority_as_emergency(self):
        self.assertTrue(d("emergency_only", False, True, False).suppressed)
        self.assertFalse(d("emergency_only", False, False, True).silent)

    def test_suppressed_calls_are_silent_but_never_dropped(self):
        r = d("emergency_only", False, False, False)
        self.assertTrue(r.silent and r.suppressed)

    def test_silent_mode_mutes_only_non_priority(self):
        r = d("allow_all", True, False, False)
        self.assertEqual((r.silent, r.suppressed, r.reason), (True, False, "silent_mode"))
        self.assertFalse(d("allow_all", True, True, False).silent)
        self.assertFalse(d("allow_all", True, False, True).silent)


if __name__ == "__main__":
    unittest.main()
