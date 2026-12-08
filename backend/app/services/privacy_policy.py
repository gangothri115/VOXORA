"""Incoming-call notification policy.

Pure functions with no framework imports so the rules are easy to unit-test.
This decides HOW an incoming call is presented to the receiver. It never decides
whether the call can be set up: offer/answer/ICE signalling is unaffected, and the
caller is never told the receiver is offline because of privacy settings.
"""
from dataclasses import dataclass

AVAILABILITY_MODES = ("priority_emergency", "allow_all", "emergency_only")


@dataclass(frozen=True)
class Decision:
    silent: bool       # frontend must not play a ringtone
    suppressed: bool   # call was held back from normal ringing by availability rules
    reason: str        # short machine-readable reason


def decide_incoming(mode: str, silent_mode: bool, caller_is_priority: bool,
                    caller_is_emergency: bool) -> Decision:
    """Return how the receiver's client should present an incoming call.

    caller_* flags describe how the RECEIVER classified the caller in their contacts
    (an unknown caller has both flags False).
    """
    if mode == "emergency_only":
        eligible = caller_is_emergency
    elif mode == "priority_emergency":
        eligible = caller_is_priority or caller_is_emergency
    else:  # "allow_all" and any unknown legacy value: preserve normal behaviour
        eligible = True

    if not eligible:
        return Decision(silent=True, suppressed=True, reason="availability_mode")

    # Silent mode mutes the ringtone for non-priority callers; priority and
    # emergency contacts still ring normally.
    if silent_mode and not (caller_is_priority or caller_is_emergency):
        return Decision(silent=True, suppressed=False, reason="silent_mode")

    return Decision(silent=False, suppressed=False, reason="normal")
