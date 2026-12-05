#!/usr/bin/env python3
# Bookkeeping for the loop: moves tasks from the board's queue to Done and adds the log line.
#   python3 scripts/board-done.py "T-002,T-003" "what was done" "agent/model" "result note"
import re, sys, datetime
ids, what, who, note = sys.argv[1].split(','), sys.argv[2], sys.argv[3], sys.argv[4]
today = datetime.date.today().isoformat()
s = open('loop/BOARD.md').read()
for i in ids:
    s = re.sub(r'- %s[ (][^\n]*\n' % re.escape(i), '', s)
s = s.replace('## Done\n\n', '## Done\n\n- %s · %s · %s\n' % (today, ', '.join(ids), what), 1)
open('loop/BOARD.md', 'w').write(s)
open('loop/LOG.md', 'a').write('%s · %s · %s · %s\n' % (today, ', '.join(ids), who, note))
