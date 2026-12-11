import importlib
import math
import unittest

context = importlib.import_module('violence-context')

class ScoringTests(unittest.TestCase):
    def test_credits_do_not_get_flagged_only_by_gore_model(self):
        self.assertLess(context.combine_scores([.09, .03, .08], .94), .5)

    def test_crop_does_not_override_harmless_full_frame(self):
        self.assertLess(context.combine_scores([.05, .77, .4], .29), .5)
        self.assertLess(context.combine_scores([.316, .32, .699], .03), .5)

    def test_contextually_supported_wide_shot_is_recovered(self):
        self.assertGreaterEqual(context.combine_scores([.42, .57, .63], .04), .5)
        self.assertGreaterEqual(context.combine_scores([.6, .36, .58], .04), .5)

    def test_skipping_unnecessary_crops_preserves_flag_decisions(self):
        import random
        rng = random.Random(42)
        for threshold in [.4, .5, .65]:
            for _ in range(1000):
                scores = [rng.random() for _ in range(3)]
                gore = rng.random()
                complete = context.combine_scores(scores, gore)
                quick = context.combine_scores([scores[0]] * 3, gore)
                if quick < threshold and scores[0] + .15 >= threshold:
                    quick = complete
                self.assertEqual(complete >= threshold, quick >= threshold)

    def test_bad_model_output_fails_instead_of_becoming_no_detections(self):
        for scores, gore in [([math.nan, .2, .3], .4), ([.1, .2], .4), ([.1, .2, .3], math.inf), ([.1, 1.5, .3], .4)]:
            with self.assertRaises(RuntimeError):
                context.combine_scores(scores, gore)

if __name__ == '__main__':
    unittest.main()
