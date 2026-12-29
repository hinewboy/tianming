import gzip,json,tempfile,unittest
from pathlib import Path
from replay_guard import retryable,archive

class RetryTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root=Path(d.name)/'fresh'
        self.work=self.root/'run-2'
        self.work.mkdir(parents=True)
        (self.root/'empty.progress.json').write_text(json.dumps(dict(turns=[{},{}],checkpoints=[{'turn':3}])))
        (self.root/'run.log').write_text('Error: Turn returned idle without committing after 3')
        (self.work/'empty.save.json.gz').write_bytes(gzip.compress(b'{}'))
        self.report=self.work/'empty.reload.json'
        self.report.write_text('{"turns":[]}')
    def test_once(self):
        attempt=retryable(self.root)
        self.assertEqual(attempt[2],2)
        archive(self.root,attempt)
        self.assertTrue((self.root/'interruption-2/run.log').exists())
        (self.root/'run.log').write_text('Error: Turn returned idle without committing after 3')
        self.assertIsNone(retryable(self.root))
    def test_unresolved(self):
        for failure in [dict(waiting={'busy':True}),dict(waiting={'commit':True}),
                        dict(network={'fetch':1}),dict(nativeAttempts=1),dict(errors=['Error']),
                        dict(external={'sample':1}),dict(turns=[{}]),dict(sockets=1),dict(storage={"error":"SAVE_WRITE_TIMEOUT"})]:
            self.report.write_text(json.dumps(dict({'turns':[]},**failure)))
            self.assertIsNone(retryable(self.root))
        self.report.write_text('{"turns":[]}')
        (self.root/'run.log').write_text('Error: endTurn error: invalid data')
        self.assertIsNone(retryable(self.root))
    def test_saved(self):
        self.report.write_text('{"turns":[{"turn":4}]}')
        (self.work/'verified.json').write_text('{"turns":[{"turn":4}],"file":"turn-4.gz","checkpoint":{"turn":4}}')
        (self.work/'turn-4.gz').write_bytes(gzip.compress(b'{}'))
        self.assertEqual(retryable(self.root)[2],3)

if __name__=='__main__':unittest.main()
