"""What the names two pins are given say about joining them (src/kabelschau/names.py, rules.py): a supply in any
of its usual forms on a ground is stopped, a signal named after a supply is not taken for one, and what is
ordinarily one net asks no one for a confirmation."""
import pytest

from kabelschau.design import Design
from kabelschau.rules import net_role


def two(a, b, signal=None, **over) -> dict:
    """Two boards, A and B, each with a one-pin J1 on the net given, and one wire between them that has all
    it needs. ``a`` and ``b`` may be pins: ``{net, role, volts, ...}``."""
    pins = [dict({"pin": "1"}, **(p if isinstance(p, dict) else {"net": p})) for p in (a, b)]
    return dict({
        "kabelschau": 3, "name": "t",
        "styles": [{"id": "S", "maker": "M", "part": "X-1", "pincount": 1, "mates": ["HDR-1"]}],
        "connectors": [{"id": "P1", "style": "S"}, {"id": "P2", "style": "S"}],
        "topology": {"segments": [{"id": "S1", "between": ["P1", "P2"], "length_mm": 100}]},
        "wires": [dict({"id": "W1", "from": "P1.1", "to": "P2.1", "awg": 24, "color": "RD"}, **({"signal": signal} if signal else {}))],
        "devices": [{"id": n, "interfaces": [{"id": n + "-J1", "ref": "J1", "part": "HDR-1", "pins": [p]}]} for n, p in zip("AB", pins)],
        "bindings": [{"interface": "A-J1", "connector": "P1", "pins": {"1": 1}},
                     {"interface": "B-J1", "connector": "P2", "pins": {"1": 1}}]}, **over)


def rule(a, b, signal=None):
    """The one rule that finds something about joining two pins, or None."""
    d = Design(two(a, b, signal))
    assert len(d.risks) < 2 and d.release()["formal"] == (not d.risks), d.risks
    return d.risks[0]["rule"] if d.risks else None


SUPPLIES = {"+5V": 5, "5V0": 5, "5V": 5, "+3V3": 3.3, "3.3V": 3.3, "3V3_SENS": 3.3, "EPS_5V": 5, "VBUS_5V": 5, "5V_USB": 5,
            "5V_SW": 5, "+3.3VA": 3.3, "-12V": -12, "12VDC": 12, "28V_MAIN": 28, "V3P3": 3.3, "VDD_1V8": 1.8, "CAN_5V": 5,
            "TEMP_5V": 5, "PWR": None, "POWER": None, "EPS_PWR": None, "VIN": None, "VBUS": None, "VCC": None, "VDD": None,
            "VDDA": None, "VBAT": None, "V_BAT": None, "+BATT": None, "BAT+": None, "V+": None, "VSYS": None, "/PSU/VIN": None}
GROUNDS = ["GND", "AGND", "DGND", "PGND", "SIG_GND", "GNDA", "GND_5V", "5V_GND", "RTN", "VBAT_RTN", "PWR_RTN", "28V_RTN", "BAT-",
           "VBAT-", "0V", "VSS", "GROUND", "/PSU/GND"]
SIGNALS = ["PWR_GOOD", "PWR_EN", "PWR_OK", "PGOOD", "VIN_SENSE", "5V_EN", "EN_5V", "5V_PG", "VBUS_DET", "VBAT_SENSE", "BAT_TEMP",
           "BAT_NTC", "LOW_BAT", "PWR_LED", "PWR_BTN", "3V3_FAULT", "VBAT_MON", "ADC_VBAT", "VREF", "SDA_3V3", "TX_5V", "GND_SENSE", "0-10V",
           "POWER_ON", "I2C_SDA", "RESET", "D5", "A0", "VIDEO", "BATCH", "GNSS_TX", "RETRY"]


@pytest.mark.parametrize("name", SUPPLIES)
def test_a_supply_is_read_from_any_usual_form_of_its_name(name):
    got = net_role(name)
    assert (got["role"], got["volts"]) == ("supply", SUPPLIES[name])
    assert [rule(name, g) for g in ("GND", "AGND", "RTN", "0V")] == ["power-conflict"] * 4
    assert rule("GND", name) == "power-conflict"


@pytest.mark.parametrize("name", GROUNDS)
def test_a_return_is_a_ground_whatever_supply_it_is_named_after(name):
    assert net_role(name)["role"] == "ground"
    assert [rule(name, "GND"), rule(name, "+5V"), rule("VBAT", name)] == [None, "power-conflict", "power-conflict"]


@pytest.mark.parametrize("name", SIGNALS)
def test_a_signal_about_a_supply_is_not_a_supply(name):
    assert net_role(name)["role"] == "other"
    assert [rule(name, "+5V"), rule(name, "GND")] == ["net-mismatch", "net-mismatch"]


NO_ONE_ASKED = [("+5V", "5V0"), ("+5V", "EPS_5V"), ("5V_USB", "VBUS_5V"), ("3V3", "3.3V"), ("GND", "AGND"), ("PGND", "BAT-"),
                ("UART_TX", "UART_RX"), ("TX", "RX"), ("TXD", "RXD"), ("UART1_TXD", "RX"), ("UART1_TX", "UART1_RX"), ("TX+", "RX+"),
                ("I2C_SDA", "SDA"), ("I2C1_SCL", "SCL"), ("SPI_MOSI", "MOSI"), ("SPI_SCK", "SCLK"), ("CAN_H", "CANH"),
                ("/bus/SDA", "I2C_SDA"), ("CAN_H", "CAN_P"), ("CAN_7_N", "CANL"), ("SDA_I2C7", "SDA"), ("SDA_I2C7", "I2C7_SDA"),
                ("SDA_EXT_7", "I2C_Ext_7.SDA"), ("SCLK_7", "SPI_SCK")]
ASKED = [("CAN_H", "SPI_CLK"), ("SDA", "SCL"), ("I2C1_SDA", "I2C2_SDA"), ("UART1_TX", "UART2_RX"), ("MOSI", "MISO"), ("CAN_H", "CAN_L"),
         ("TX+", "RX-"), ("TX+", "TX-"), ("TX_EN", "RX_EN"), ("UART_TX", "I2C_SDA"), ("UART_TX", "CAN_RX"), ("RESET", "BOOT"),
         ("UART_TX", "UART_TX"), ("TX", "TXD"), ("UART_RX", "UART_RX"), ("RX", "RXD"), ("VBUS", "+5V"), ("VIN", "VBAT"), ("PWR", "+12V"),
         ("CAN_H", "CAN_N"), ("SDA_7", "SDA_8"), ("SDA_I2C7", "SDA_I2C8"), ("SDA_I2C7", "I2C8_SDA"), ("TX_EN", "RX"), ("SDA_3V3", "SDA")]


@pytest.mark.parametrize("a, b", NO_ONE_ASKED)
def test_what_is_ordinarily_one_net_needs_no_confirmation(a, b):
    assert (rule(a, b), rule(b, a)) == (None, None)


@pytest.mark.parametrize("a, b", ASKED)
def test_names_that_may_be_two_nets_wait_for_a_person(a, b):
    assert (rule(a, b), rule(b, a)) == ("net-mismatch", "net-mismatch")


def test_a_signal_named_after_the_board_it_goes_to_is_that_signal():
    doc = two("OBC_RESET", "RESET")
    assert [r["rule"] for r in Design(doc).risks] == ["net-mismatch"]
    doc["devices"][1]["name"] = "OBC"
    assert Design(doc).risks == []


def test_nothing_that_joins_a_supply_to_a_ground_or_two_voltages_slips_through():
    """Every supply on every ground, and on every other supply: stopped, or for two of which one gives no
    voltage, asked about; let through only where both give the same."""
    for a, va in SUPPLIES.items():
        assert {rule(a, g) for g in GROUNDS} == {"power-conflict"}, a
        for b, vb in SUPPLIES.items():
            same = a.rsplit("/", 1)[-1].lstrip("+") == b.rsplit("/", 1)[-1].lstrip("+")
            want = None if same or (va is not None and va == vb) else "net-mismatch" if None in (va, vb) else "power-conflict"
            assert rule(a, b) == want, (a, b)


def test_a_transmit_line_joined_to_another_is_said_to_be_one():
    risk = Design(two("UART_TX", "UART_TX", "UART_TX")).risks[0]
    assert risk["message"] == ("W1 joins two transmit lines: UART_TX (A J1 pin 1; B J1 pin 1; signal of W1). Confirm it if it is "
                               "right, or fix the wiring.")
    assert "two receive lines and none that transmits" in Design(two("RX", "RXD")).risks[0]["message"]


def test_a_six_wire_harness_asks_once_and_says_what_for():
    pairs = [("+5V", "VBUS"), ("GND", "AGND"), ("TX", "RX"), ("RX", "TX"), ("I2C_SDA", "SDA"), ("I2C_SCL", "SCL")]
    doc = two("x", "y")
    doc["styles"][0]["pincount"] = 6
    for side, (dev, b) in enumerate(zip(doc["devices"], doc["bindings"])):
        dev["interfaces"][0]["pins"] = [{"pin": str(n), "net": p[side]} for n, p in enumerate(pairs, 1)]
        b["pins"] = {str(n): n for n in range(1, 7)}
    doc["wires"] = [{"id": "W%d" % n, "from": "P1.%d" % n, "to": "P2.%d" % n, "awg": 26, "color": "BK"} for n in range(1, 7)]
    r = Design(doc).release()
    assert (r["blocking"], [(f["rule"], f["where"]) for f in r["review"]]) == ([], [("net-mismatch", "W1")])
    assert r["review"][0]["message"] == ("W1 joins supplies whose names do not say they have one voltage: +5V (A J1 pin 1) and VBUS "
                                         "(B J1 pin 1). Confirm that they have, or fix the wiring.")
    doc["devices"][1]["interfaces"][0]["pins"][0].update(role="supply-in", volts=[4.5, 5.5])       # or say what VBUS takes
    assert Design(doc).release()["formal"]
    doc["devices"][1]["interfaces"][0]["pins"][0].update(volts=[9, 20])
    assert [f["rule"] for f in Design(doc).release()["blocking"]] == ["power-conflict"]
