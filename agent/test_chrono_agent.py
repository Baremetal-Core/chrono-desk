"""Parsers of the macOS agent, against real command output (python3 -m unittest agent/test_chrono_agent.py)."""
import importlib.machinery
import os
import unittest

agent = importlib.machinery.SourceFileLoader("agent", os.path.join(os.path.dirname(__file__), "chrono-agent.py")).load_module()

VM_STAT = """Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               12345.
Pages active:                            400000.
Pages inactive:                          380000.
Pages speculative:                         5000.
Pages throttled:                              0.
Pages wired down:                        150000.
Pages purgeable:                          20000.
"Translation faults":                 123456789.
Pages copy-on-write:                    1234567.
Anonymous pages:                         420000.
Pages occupied by compressor:             80000.
"""

NETSTAT = """Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll
lo0        16384 <Link#1>                         1234     0     567890     1234     0     567890     0
lo0        16384 127           127.0.0.1          1234     -     567890     1234     -     567890     -
en0        1500  <Link#11>   a4:83:e7:12:34:56  9876543     0 7000000000  5432100     0 1000000000     0
en0        1500  192.168.1     192.168.1.50      9876543     -  7000000000  5432100     - 1000000000     -
utun0      1380  <Link#20>                          10     0       1000       10     0       2000     0
en5        1500  <Link#14>   ac:de:48:00:11:22      100     0       5000      100     0       3000     0
"""


class MacParsers(unittest.TestCase):
    def test_memory_like_activity_monitor(self):
        page = 16384
        expected = ((420000 - 20000) + 150000 + 80000) * page
        self.assertEqual(agent.parse_vm_stat(VM_STAT, 64 * 1024**3), expected)

    def test_swap(self):
        self.assertEqual(agent.parse_swapusage("total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)"), (2048 * 1024**2, int(1024.5 * 1024**2)))
        self.assertEqual(agent.parse_swapusage("total = 0.00M  used = 0.00M  free = 0.00M  (encrypted)"), (0, 0))

    def test_network_counts_physical_link_rows_once(self):
        self.assertEqual(agent.parse_netstat(NETSTAT), (7000000000 + 5000, 1000000000 + 3000))

    def test_uptime(self):
        self.assertEqual(agent.parse_boottime("{ sec = 1796000000, usec = 123 } Mon Dec  7 09:00:00 2026", 1796003600), 3600)

    def test_battery(self):
        charging = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t87%; charging; 1:02 remaining present: true\n"
        self.assertEqual(agent.parse_battery(charging), {"pct": 87, "charging": True, "onAc": True})
        discharging = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t54%; discharging; 4:10 remaining present: true\n"
        self.assertEqual(agent.parse_battery(discharging), {"pct": 54, "charging": False, "onAc": False})
        full = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t100%; charged; 0:00 remaining present: true\n"
        self.assertEqual(agent.parse_battery(full), {"pct": 100, "charging": False, "onAc": True})
        self.assertIsNone(agent.parse_battery("Now drawing from 'AC Power'\n"))


if __name__ == "__main__":
    unittest.main()
