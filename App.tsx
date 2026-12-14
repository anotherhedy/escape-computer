import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FileNode, FileType, GameState, LsEntry, PlayMetrics, TerminalLine } from './types';
import {
  ALL_EVIDENCE_FILES,
  FORBIDDEN_EVIDENCE_FILES,
  INITIAL_FILE_SYSTEM,
  REQUIRED_EVIDENCE_FILES,
} from './constants';
import { BOOT_STEPS, getCurrentProgressHint } from './storyContent';
import {
  autocompleteInput,
  cloneFileSystem,
  findFileWithFallback,
  findFirstLockedAncestor,
  findNode,
  getPathString,
  normalizeCommandInput,
  resolvePath,
  suggestClosest,
  syncContentFromTemplate,
  updateNodeAtPath,
} from './fsUtils';
import TerminalOutput from './components/TerminalOutput';
import FileTree from './components/FileTree';
import EndingScreen from './components/EndingScreen';
import {
  Monitor,
  WifiOff,
  Clock,
  RotateCcw,
  BookOpen,
  Lightbulb,
  Tv,
  X,
  ChevronRight,
  AlertTriangle,
  Loader2,
  FastForward,
} from 'lucide-react';

const PLAYER_ID_KEY = 'soul_bridge_player_id';

function getPersistentPlayerId(): string {
  let id = localStorage.getItem(PLAYER_ID_KEY);
  if (!id) {
    id = 'player_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    try {
      localStorage.setItem(PLAYER_ID_KEY, id);
    } catch {
      /* ignore */
    }
  }
  return id;
}

function makeLineId(): string {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

interface SavedStateV2 {
  fileSystem: FileNode;
  currentPath: string[];
  history: TerminalLine[];
  discoveredPaths: string[];
  readPaths?: string[];
  evidenceDiscovered: string[];
  commandHistory: string[];
  gameState: GameState;
  metrics: PlayMetrics;
}

const DEFAULT_METRICS = (): PlayMetrics => ({
  startedAt: Date.now(),
  commandCount: 0,
  hintsUsed: 0,
  easterEggsFound: [],
  storyFlags: [],
});

const App: React.FC = () => {
  const playerIdRef = useRef<string>(getPersistentPlayerId());
  const SAVE_KEY = `soul_bridge_save_v4_${playerIdRef.current}`;
  const CHECKPOINT_KEY = `soul_bridge_checkpoint_v4_${playerIdRef.current}`;

  const loadInitialState = (): SavedStateV2 => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedStateV2;
        if (parsed?.fileSystem && Array.isArray(parsed.currentPath) && Array.isArray(parsed.history)) {
          const flags = parsed.metrics?.storyFlags || [];
          const hasRunAnyDemo =
            flags.includes('ran_demo_1') ||
            flags.includes('ran_demo_2') ||
            flags.includes('ran_demo_3') ||
            flags.includes('synthesized_dark_key') ||
            flags.includes('awakened_linmo');
          const darkStillLocked = Boolean(findNode(['', 'home', 'admin', 'data', 'trash', 'dark'], parsed.fileSystem)?.password);
          return {
            ...parsed,
            fileSystem: syncContentFromTemplate(parsed.fileSystem, INITIAL_FILE_SYSTEM, {
              hideDemoScriptsIfUnrun: darkStillLocked && !hasRunAnyDemo,
              awakenedLinmo: flags.includes('awakened_linmo'),
            }),
            commandHistory: Array.isArray(parsed.commandHistory) ? parsed.commandHistory : [],
            readPaths: Array.isArray(parsed.readPaths) ? parsed.readPaths : [],
            evidenceDiscovered: Array.isArray(parsed.evidenceDiscovered) ? parsed.evidenceDiscovered : [],
            metrics: parsed.metrics || DEFAULT_METRICS(),
          };
        }
      }
    } catch {
      /* ignore corrupted save */
    }
    return {
      fileSystem: cloneFileSystem(INITIAL_FILE_SYSTEM),
      currentPath: [''],
      history: [],
      discoveredPaths: ['/'],
      readPaths: [],
      evidenceDiscovered: [],
      commandHistory: [],
      gameState: GameState.BOOT,
      metrics: DEFAULT_METRICS(),
    };
  };

  const initialRef = useRef<SavedStateV2 | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialState();
  }
  const initial = initialRef.current;

  const [fileSystem, setFileSystem] = useState<FileNode>(initial.fileSystem);
  const [currentPath, setCurrentPath] = useState<string[]>(initial.currentPath);
  const [history, setHistory] = useState<TerminalLine[]>(initial.history);
  const [commandHistory, setCommandHistory] = useState<string[]>(initial.commandHistory);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [input, setInput] = useState('');
  const [discoveredPaths, setDiscoveredPaths] = useState<Set<string>>(new Set(initial.discoveredPaths));
  const [readPaths, setReadPaths] = useState<Set<string>>(new Set(initial.readPaths || []));
  const [evidenceDiscovered, setEvidenceDiscovered] = useState<Set<string>>(new Set(initial.evidenceDiscovered));
  const [gameState, setGameState] = useState<GameState>(initial.gameState);
  const [metrics, setMetrics] = useState<PlayMetrics>(initial.metrics);
  const [bootSequence, setBootSequence] = useState<string[]>([]);

  // UI 辅助状态
  const [nowStr, setNowStr] = useState(() => new Date().toLocaleTimeString('zh-CN', { hour12: false }));
  const [showHelpPanel, setShowHelpPanel] = useState(false);
  const [showHintPanel, setShowHintPanel] = useState(false);
  const [revealedHints, setRevealedHints] = useState<Record<string, number>>({});
  const [crtEnabled, setCrtEnabled] = useState(true);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [isNarrowViewport, setIsNarrowViewport] = useState(() => window.innerWidth < 900);
  const [dismissNarrowBanner, setDismissNarrowBanner] = useState(false);
  const [tabHintText, setTabHintText] = useState<string | null>(null);
  const [pendingKeySynth, setPendingKeySynth] = useState(false);

  // 逐段演出队列（技术执行行快速响应不让玩家以为卡死；对话与剧情按字数留足阅读反应时间）
  const pendingSequenceRef = useRef<Array<Omit<TerminalLine, 'id'>>>([]);
  const sequenceOnDoneRef = useRef<(() => void) | null>(null);
  const sequenceTimerRef = useRef<number | null>(null);
  const [sequenceStatus, setSequenceStatus] = useState<{
    active: boolean;
    label: string;
    current: number;
    total: number;
  }>({ active: false, label: '', current: 0, total: 0 });
  const isStreamingSequence = sequenceStatus.active;

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bootTimersRef = useRef<number[]>([]);
  const bootStartedRef = useRef(false);

  // 实时顶栏时钟 + 桌面宽度监测
  useEffect(() => {
    const clockId = window.setInterval(() => {
      setNowStr(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
    }, 1000);
    const onResize = () => setIsNarrowViewport(window.innerWidth < 900);
    window.addEventListener('resize', onResize);
    return () => {
      window.clearInterval(clockId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // 自动存档
  useEffect(() => {
    if (gameState === GameState.BOOT) return;
    const payload: SavedStateV2 = {
      fileSystem,
      currentPath,
      history: history.slice(-260),
      discoveredPaths: Array.from(discoveredPaths),
      readPaths: Array.from(readPaths),
      evidenceDiscovered: Array.from(evidenceDiscovered),
      commandHistory: commandHistory.slice(-80),
      gameState,
      metrics,
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore quota */
    }
  }, [
    fileSystem,
    currentPath,
    history,
    discoveredPaths,
    readPaths,
    evidenceDiscovered,
    commandHistory,
    gameState,
    metrics,
    SAVE_KEY,
  ]);

  const appendLines = useCallback((items: Array<Omit<TerminalLine, 'id'>>) => {
    setHistory((prev) => [
      ...prev,
      ...items.map((item) => ({ ...item, id: makeLineId() })),
    ]);
  }, []);

  /** 区分技术输出行与阅读段落的节奏：技术回显快速推进（防误以为卡死），对话与剧情留足反应时间 */
  const calcReadingDelayMs = (line: Omit<TerminalLine, 'id'>): number => {
    const cleanLen = line.content.replace(/\s+/g, '').length;
    if (line.type === 'system' || line.type === 'error') {
      return 850;
    }
    if (line.type === 'output' && !line.dramatic) {
      // 纯脚本技术日志：给玩家一眼扫完的时间，不拖沓
      return Math.min(1800, Math.max(950, 750 + cleanLen * 10));
    }
    if (cleanLen <= 20) return 1800;
    if (cleanLen <= 48) return 2500;
    if (cleanLen <= 95) return 3400;
    return Math.min(5000, 2400 + cleanLen * 24);
  };

  const finishSequenceNow = useCallback(() => {
    if (sequenceTimerRef.current !== null) {
      window.clearTimeout(sequenceTimerRef.current);
      sequenceTimerRef.current = null;
    }
    if (pendingSequenceRef.current.length > 0) {
      const rest = pendingSequenceRef.current.splice(0);
      appendLines(rest);
    }
    setSequenceStatus({ active: false, label: '', current: 0, total: 0 });
    const done = sequenceOnDoneRef.current;
    sequenceOnDoneRef.current = null;
    done?.();
  }, [appendLines]);

  const emitNextSequenceItem = useCallback(() => {
    if (sequenceTimerRef.current !== null) {
      window.clearTimeout(sequenceTimerRef.current);
      sequenceTimerRef.current = null;
    }
    const nextLine = pendingSequenceRef.current.shift();
    if (!nextLine) {
      setSequenceStatus({ active: false, label: '', current: 0, total: 0 });
      const done = sequenceOnDoneRef.current;
      sequenceOnDoneRef.current = null;
      done?.();
      return;
    }
    appendLines([nextLine]);

    const remaining = pendingSequenceRef.current.length;
    if (remaining === 0) {
      setSequenceStatus({ active: false, label: '', current: 0, total: 0 });
      const done = sequenceOnDoneRef.current;
      sequenceOnDoneRef.current = null;
      done?.();
      return;
    }

    setSequenceStatus((prev) => ({
      ...prev,
      active: true,
      current: prev.total - remaining,
    }));

    const waitMs = calcReadingDelayMs(nextLine);
    sequenceTimerRef.current = window.setTimeout(emitNextSequenceItem, waitMs);
  }, [appendLines]);

  const enqueueSequence = useCallback(
    (items: Array<Omit<TerminalLine, 'id'>>, onDone?: () => void, label = '正在执行中') => {
      finishSequenceNow();
      const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced || items.length <= 1) {
        appendLines(items);
        onDone?.();
        return;
      }

      pendingSequenceRef.current = [...items];
      sequenceOnDoneRef.current = onDone || null;
      setSequenceStatus({ active: true, label, current: 1, total: items.length });
      emitNextSequenceItem();
    },
    [appendLines, emitNextSequenceItem, finishSequenceNow]
  );

  // 完成开机并自动呈现 /tmp/start.txt 苏醒独白与入门轻引导
  const finishBoot = useCallback(() => {
    bootTimersRef.current.forEach((t) => window.clearTimeout(t));
    bootTimersRef.current = [];
    setGameState(GameState.PLAYING);
    const startFile = findNode(['', 'tmp', 'start.txt'], INITIAL_FILE_SYSTEM);
    setDiscoveredPaths((prev) => {
      const next = new Set(prev);
      next.add('/');
      next.add('/tmp');
      return next;
    });
    appendLines([
      {
        type: 'system',
        content: '会话已接管 · 当前位置：/（按 Tab 可自动补全，↑/↓ 回溯历史，点击左侧文件树或 ls 条目也可操作）',
      },
      { type: 'header', content: '/tmp/start.txt（开机自检日志）' },
      { type: 'output', content: startFile?.content || '', dramatic: true },
      {
        type: 'system',
        content: '第一步建议：输入 ls 查看根目录，或直接输入 cd home 0000 进入用户区。',
      },
    ]);
  }, [appendLines]);

  // 开机动画（支持随时跳过）
  useEffect(() => {
    if (gameState !== GameState.BOOT || bootStartedRef.current) return;
    bootStartedRef.current = true;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      finishBoot();
      return;
    }

    let delay = 0;
    BOOT_STEPS.forEach((step, idx) => {
      delay += 260 + Math.floor(Math.random() * 180);
      const timer = window.setTimeout(() => {
        setBootSequence((prev) => [...prev, step]);
        if (idx === BOOT_STEPS.length - 1) {
          const doneTimer = window.setTimeout(finishBoot, 450);
          bootTimersRef.current.push(doneTimer);
        }
      }, delay);
      bootTimersRef.current.push(timer);
    });

    return () => {
      bootTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, [gameState, finishBoot]);

  // 自动滚动到底部并维持输入框焦点
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history, bootSequence, gameState]);

  useEffect(() => {
    if (gameState === GameState.PLAYING) {
      inputRef.current?.focus();
    }
  }, [gameState]);

  const recordStoryFlag = useCallback((flag?: string) => {
    if (!flag) return;
    setMetrics((prev) =>
      prev.storyFlags.includes(flag) ? prev : { ...prev, storyFlags: [...prev.storyFlags, flag] }
    );
  }, []);

  const recordEasterEgg = useCallback((eggId?: string) => {
    if (!eggId) return;
    setMetrics((prev) =>
      prev.easterEggsFound.includes(eggId)
        ? prev
        : { ...prev, easterEggsFound: [...prev.easterEggsFound, eggId] }
    );
  }, []);

  const markFileRead = useCallback((pathStr?: string) => {
    if (!pathStr) return;
    setReadPaths((prev) => {
      if (prev.has(pathStr)) return prev;
      const next = new Set(prev);
      next.add(pathStr);
      return next;
    });
  }, []);

  const collectEvidenceIfNeeded = useCallback(
    (node: FileNode, fsSnapshot: FileNode): FileNode => {
      if (!node.isEvidence) return fsSnapshot;
      const userFolder = findNode(['', 'home', 'user'], fsSnapshot);
      const alreadyInUser = Boolean(userFolder?.children?.some((c) => c.name === node.name));
      const firstTimeEver = !evidenceDiscovered.has(node.name);

      if (firstTimeEver) {
        setEvidenceDiscovered((prev) => new Set(prev).add(node.name));
      }

      if (!alreadyInUser) {
        const nextFs = updateNodeAtPath(fsSnapshot, ['', 'home', 'user'], (folder) => ({
          ...folder,
          children: [...(folder.children || []), { ...node, isEvidence: false, isHidden: false }],
        }));
        appendLines([
          {
            type: 'success',
            content: firstTimeEver
              ? `已收录关键证据：${node.name}（已自动备份至 /home/user/）`
              : `已重新恢复证据：${node.name}（已放回 /home/user/）`,
          },
        ]);
        return nextFs;
      }

      return fsSnapshot;
    },
    [appendLines, evidenceDiscovered]
  );

  const presentFileContent = useCallback(
    (fileNode: FileNode, displayPath: string) => {
      markFileRead(displayPath);
      recordEasterEgg(fileNode.easterEggId);
      const content = fileNode.content || '';

      const onRevealFinished = () => {
        recordStoryFlag(fileNode.storyFlag);
        // 完整读完「沉睡的生命体」对话后，才将文件名与身份状态更新为「林墨的意识」，避免提前剧透
        if (fileNode.storyFlag === 'awakened_linmo' && fileNode.name === '沉睡的生命体') {
          markFileRead('/home/admin/data/trash/dark/林墨的意识');
          setFileSystem((prevFs) =>
            updateNodeAtPath(prevFs, ['', 'home', 'admin', 'data', 'trash', 'dark', '沉睡的生命体'], (n) => ({
              ...n,
              name: '林墨的意识',
            }))
          );
          appendLines([
            {
              type: 'system',
              content: '档案标识已更新：/home/admin/data/trash/dark/沉睡的生命体 → 林墨的意识',
            },
          ]);
        }
      };

      if (fileNode.dramaticReveal) {
        const paragraphs = content.split(/\n\n+/).filter(Boolean);
        appendLines([{ type: 'header', content: displayPath }]);
        enqueueSequence(
          paragraphs.map((p) => ({
            type: 'output' as const,
            content: p,
            dramatic: true,
          })),
          onRevealFinished,
          '正在接收意识信号'
        );
      } else {
        appendLines([
          { type: 'header', content: displayPath },
          { type: 'output', content },
        ]);
        onRevealFinished();
      }
    },
    [appendLines, enqueueSequence, markFileRead, recordEasterEgg, recordStoryFlag]
  );

  const saveCheckpoint = useCallback(
    (fsToSave: FileNode, pathToSave: string[]) => {
      const payload: SavedStateV2 = {
        fileSystem: fsToSave,
        currentPath: pathToSave,
        history: history.slice(-260),
        discoveredPaths: Array.from(discoveredPaths),
        readPaths: Array.from(readPaths),
        evidenceDiscovered: Array.from(evidenceDiscovered),
        commandHistory: commandHistory.slice(-80),
        gameState: GameState.PLAYING,
        metrics,
      };
      try {
        localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(payload));
      } catch {
        /* ignore */
      }
    },
    [CHECKPOINT_KEY, commandHistory, discoveredPaths, evidenceDiscovered, history, metrics, readPaths]
  );

  const restoreFromCheckpoint = useCallback(() => {
    try {
      const raw = localStorage.getItem(CHECKPOINT_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as SavedStateV2;
      setFileSystem(data.fileSystem);
      setCurrentPath(['', 'home', 'user']);
      setHistory([
        ...data.history,
        {
          id: makeLineId(),
          type: 'system',
          content: '已回溯至传输前节点，并切换至 /home/user（可输入 ls 查看待传证据，用 rm 剔除病毒文件）。',
        },
      ]);
      setDiscoveredPaths(new Set([...data.discoveredPaths, '/home/user']));
      setReadPaths(new Set(data.readPaths || []));
      setEvidenceDiscovered(new Set(data.evidenceDiscovered));
      setCommandHistory(data.commandHistory || []);
      setMetrics({ ...data.metrics, finishedAt: undefined });
      setGameState(GameState.PLAYING);
    } catch {
      /* ignore */
    }
  }, [CHECKPOINT_KEY]);

  const handleRestartFresh = useCallback(() => {
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(CHECKPOINT_KEY);
    } catch {
      /* ignore */
    }
    window.location.reload();
  }, [CHECKPOINT_KEY, SAVE_KEY]);

  /** 玩家在三脚本全部运行完后确认交互，执行最终动态密钥合成 */
  const runFinalKeySynthesis = useCallback(() => {
    setPendingKeySynth(false);
    recordStoryFlag('synthesized_dark_key');
    enqueueSequence(
      [
        { type: 'system', content: '[exec] ./seconddemo.sh --apply-cache -> synthesizing rotating token ...' },
        {
          type: 'output',
          content:
            'load /tmp/.dark_seed  : 0x7a4f2026 [OK]\nload /tmp/.dark_drift : -14s [OK]\ntoken_slot            : 20471\nsha256 -> base32[0:9] : done',
        },
        {
          type: 'success',
          content: '破解成功！/home/admin/data/trash/dark 动态密钥：fygr5673o',
          copyText: 'fygr5673o',
        },
        {
          type: 'monologue',
          content: '（真的算出来了！密钥是 fygr5673o，输入 cd dark fygr5673o 就能打开回收站里那个加密目录了。）',
        },
      ],
      undefined,
      '正在合成动态密钥'
    );
  }, [enqueueSequence, recordStoryFlag]);

  const executeScript = useCallback(
    (action: string, args: string[], activeFs: FileNode, activePath: string[]) => {
      switch (action) {
        case 'ALARM_SCRIPT': {
          recordStoryFlag('alarm_called');
          enqueueSequence(
            [
              {
                type: 'system',
                content: '[exec] ./报警.sh -> opening /dev/net/voip_legacy0 (SIP INVITE emergency.local-relay:5060)',
              },
              { type: 'output', content: 'SIP/2.0 180 Ringing ... SIP/2.0 200 OK (codec=G.711u, voice channel established)' },
              { type: 'dialogue', content: '警察：喂？哪位？' },
              { type: 'dialogue', content: '你：我要报警，“未来之星”公司非法囚禁并进行人体实验！' },
              {
                type: 'dialogue',
                content: '警察：先生，请不要开玩笑。如果你没有确凿的证据，我们将按照骚扰电话处理。\n（嘟——对方已挂断，SIP BYE received）',
              },
              {
                type: 'monologue',
                content:
                  '（看来没有证据是行不通的，得先把公司犯罪的证据找齐。读到的关键证据会自动存进 /home/user 文件夹里，我记得公司的数据都放在 /home/admin/data 下面，先去那边查查。）',
              },
            ],
            undefined,
            '正在运行 ./报警.sh · 外线通话中'
          );
          break;
        }

        case 'DEMO_1_SCRIPT': {
          const prevFlags = metrics.storyFlags;
          const nextHas2 = prevFlags.includes('ran_demo_2');
          const nextHas3 = prevFlags.includes('ran_demo_3');
          const allThreeNowDone = nextHas2 && nextHas3;
          recordStoryFlag('ran_demo_1');

          const seq: Array<Omit<TerminalLine, 'id'>> = [
            { type: 'system', content: '[exec] ./firstdemo.sh -> probing /home/admin/data/trash/dark handshake ...' },
            {
              type: 'output',
              content: `[1/5] try "123456"      -> 403 DENIED
[2/5] try "888888"      -> 403 DENIED
[3/5] try "admin123"    -> 403 DENIED
[4/5] try "futurestar"  -> 403 DENIED
[5/5] try "wutianci"    -> 403 DENIED
[WARN] auth_probe captured handshake header: SEED_HEX=0x7a4f2026
[CACHE] saved -> /tmp/.dark_seed`,
            },
            {
              type: 'monologue',
              content: allThreeNowDone
                ? '（字典果然撞不开，不过报错回显把动态锁的种子 0x7a4f2026 抓出来了！加上刚才的时钟漂移，三个脚本凑齐全部参数了！）'
                : '（靠常见口令果然撞不开……不过握手回显把动态锁的种子 0x7a4f2026 漏出来了，已经自动存进 /tmp/.dark_seed。再把另外的脚本也跑一遍看看！）',
            },
          ];

          enqueueSequence(
            seq,
            () => {
              if (allThreeNowDone && !prevFlags.includes('synthesized_dark_key')) {
                setPendingKeySynth(true);
              }
            },
            '正在运行 ./firstdemo.sh'
          );
          break;
        }

        case 'DEMO_3_SCRIPT': {
          const prevFlags = metrics.storyFlags;
          const nextHas1 = prevFlags.includes('ran_demo_1');
          const nextHas2 = prevFlags.includes('ran_demo_2');
          const allThreeNowDone = nextHas1 && nextHas2;
          recordStoryFlag('ran_demo_3');

          const seq: Array<Omit<TerminalLine, 'id'>> = [
            { type: 'system', content: '[exec] ./thirddemo.sh -> scanning /dev/shm & comparing hardware RTC ...' },
            {
              type: 'output',
              content: `[INFO] shm cache empty (0 residual tokens found)
hwclock --compare:
  system_utc : 2026-01-20 00:00:00
  local_rtc  : 2026-01-19 23:59:46  (DRIFT = -14s)
uptime_sec=2297220  |  cpu_temp=76.8°C (老周备注：太烫猫屁股)
[CACHE] saved -> /tmp/.dark_drift`,
            },
            {
              type: 'monologue',
              content: allThreeNowDone
                ? '（内存里没留残余令牌，但测出这台老电脑的时钟慢了 14 秒！种子和时钟漂移都齐全了，可以立刻合成密钥了！）'
                : '（内存缓存早清空了，不过测出这台老主机的硬件时钟比标准时间慢了 14 秒，脚本已经自动存进 /tmp/.dark_drift。再把另外的脚本也运行一遍试试！）',
            },
          ];

          enqueueSequence(
            seq,
            () => {
              if (allThreeNowDone && !prevFlags.includes('synthesized_dark_key')) {
                setPendingKeySynth(true);
              }
            },
            '正在运行 ./thirddemo.sh'
          );
          break;
        }

        case 'DEMO_2_SCRIPT': {
          const prevFlags = metrics.storyFlags;
          const hasSeed = prevFlags.includes('ran_demo_1');
          const hasDrift = prevFlags.includes('ran_demo_3');
          recordStoryFlag('ran_demo_2');

          if (prevFlags.includes('synthesized_dark_key')) {
            appendLines([
              {
                type: 'success',
                content: '动态密钥已由缓存参数算出：fygr5673o（使用 cd dark fygr5673o 解锁）',
                copyText: 'fygr5673o',
              },
            ]);
            return;
          }

          if (!hasSeed || !hasDrift) {
            const missingParts: string[] = [];
            if (!hasSeed) missingParts.push('/tmp/.dark_seed (握手种子)');
            if (!hasDrift) missingParts.push('/tmp/.dark_drift (时钟漂移)');
            enqueueSequence(
              [
                { type: 'system', content: '[exec] ./seconddemo.sh -> checking required cache files ...' },
                {
                  type: 'error',
                  content: `[ERR] 缺少前置参数缓存：${missingParts.join('、')} (exit 2)`,
                },
                {
                  type: 'monologue',
                  content:
                    '（原来这个脚本才是用来算最终密钥的，可它需要提前拿到握手种子和时钟漂移才跑得通……老周藏在回收站里的另外几个脚本，八成就是用来采集这两个参数的，先去把它们找出来跑一遍！）',
                },
              ],
              undefined,
              '正在运行 ./seconddemo.sh'
            );
            return;
          }

          enqueueSequence(
            [
              { type: 'system', content: '[exec] ./seconddemo.sh -> checking required cache files ...' },
              {
                type: 'output',
                content: '[OK] 检测到 /tmp/.dark_seed (0x7a4f2026) 与 /tmp/.dark_drift (-14s)，参数已齐备。',
              },
            ],
            () => {
              setPendingKeySynth(true);
            },
            '正在运行 ./seconddemo.sh'
          );
          break;
        }

        case 'DISGUISE_SCRIPT': {
          if (args.length < 2) {
            appendLines([
              {
                type: 'error',
                content:
                  '参数不足。用法：./伪装.sh <证据目录路径> <伪装目标文件夹名>\n示例：./伪装.sh /home/user 猫咪照片/',
              },
            ]);
            return;
          }

          const srcArg = args[0].replace(/\/+$/, '');
          const targetArg = args[1].replace(/\/+$/, '');
          const validSrc =
            srcArg === '/home/user' ||
            srcArg === '../user' ||
            srcArg === '../../user' ||
            srcArg === 'user';
          const validTarget = targetArg.includes('猫咪照片');

          if (!validSrc) {
            appendLines([
              {
                type: 'error',
                content: `源路径无效：${args[0]}。收集到的证据存放在 /home/user，请使用 /home/user 作为第一个参数。`,
              },
            ]);
            return;
          }

          if (!validTarget) {
            appendLines([
              {
                type: 'error',
                content: `伪装目标「${args[1]}」未命中防火墙白名单。请查看 /home/admin/data 下有没有毫无威胁的日常文件夹（例如：猫咪照片/）。`,
              },
            ]);
            return;
          }

          const userFolder = findNode(['', 'home', 'user'], activeFs);
          const userFiles = userFolder?.children?.map((c) => c.name) || [];

          const missingRequired = REQUIRED_EVIDENCE_FILES.filter((f) => !userFiles.includes(f));
          const presentForbidden = FORBIDDEN_EVIDENCE_FILES.filter((f) => userFiles.includes(f));

          if (missingRequired.length > 0) {
            const deletedKnown = missingRequired.filter((f) => evidenceDiscovered.has(f));
            const hintMsg =
              deletedKnown.length > 0
                ? `其中 ${deletedKnown.join('、')} 你此前已找到但似乎被移出了 /home/user——可以回到对应原目录重新 cat 一遍恢复它。`
                : `当前 /home/user 中还缺少 ${missingRequired.length} 份核心真实证据，请继续探索公司各个目录补齐后再传输。`;
            appendLines([
              {
                type: 'error',
                content: `校验失败：证据链尚不完整（真证据已齐 ${
                  REQUIRED_EVIDENCE_FILES.length - missingRequired.length
                }/${REQUIRED_EVIDENCE_FILES.length}）。\n${hintMsg}`,
              },
            ]);
            return;
          }

          saveCheckpoint(activeFs, activePath);

          enqueueSequence(
            [
              {
                type: 'system',
                content: `[exec] ./伪装.sh /home/user 猫咪照片/  (files=${userFiles.length})`,
              },
              {
                type: 'output',
                content:
                  'tar: packing /home/user -> /tmp/.pkg_outbound.tar.gz [OK]\nmanifest: rewrite root header -> "猫咪照片/" (whitelist matched) [OK]\nfs_tunnel_send: streaming chunks via /dev/net/voip_legacy0 ...',
              },
              {
                type: 'system',
                content: 'fs_dpi_guard: scanning payload signatures ...',
              },
            ],
            () => {
              window.setTimeout(() => {
                setMetrics((prev) => ({ ...prev, finishedAt: Date.now() }));
                if (presentForbidden.length > 0) {
                  setGameState(GameState.LOSE);
                } else {
                  setGameState(GameState.WIN);
                }
              }, 1100);
            },
            '正在打包并外传证据数据包'
          );
          break;
        }
      }
    },
    [appendLines, enqueueSequence, evidenceDiscovered, metrics.storyFlags, recordStoryFlag, saveCheckpoint]
  );

  const handleCommand = useCallback(
    (rawStr: string) => {
      if (isStreamingSequence) {
        finishSequenceNow();
      }

      const cleaned = normalizeCommandInput(rawStr);
      if (!cleaned) return;

      const curPathStr = getPathString(currentPath);

      // 优先处理动态密钥合成交互确认 (y/n)
      if (pendingKeySynth) {
        const lowerAns = cleaned.toLowerCase();
        if (lowerAns === 'y' || lowerAns === 'yes') {
          appendLines([{ type: 'input', content: cleaned, path: curPathStr }]);
          runFinalKeySynthesis();
          return;
        }
        if (lowerAns === 'n' || lowerAns === 'no') {
          appendLines([
            { type: 'input', content: cleaned, path: curPathStr },
            { type: 'system', content: '已暂缓合成，稍后随时可运行 ./seconddemo.sh 重新触发合成。' },
          ]);
          setPendingKeySynth(false);
          return;
        }
      }
      appendLines([{ type: 'input', content: cleaned, path: curPathStr }]);
      setCommandHistory((prev) => [...prev, cleaned]);
      setHistoryCursor(-1);
      setTabHintText(null);
      setMetrics((prev) => ({ ...prev, commandCount: prev.commandCount + 1 }));

      const parts = cleaned.split(/\s+/);
      const rawCmd = parts[0];
      const cmd = rawCmd.toLowerCase();
      const args = parts.slice(1);

      // 彩蛋：sudo 拦截
      if (cmd === 'sudo') {
        recordEasterEgg('egg_sudo');
        appendLines([
          {
            type: 'error',
            content: '[sudo] 检测到 18 楼安全策略锁定：你不在未来之星董事会的白名单里。此事不会上报（大概）。',
          },
        ]);
        return;
      }

      // 彩蛋：whoami 随剧情阶段动态变化（未唤醒林墨前不提前剧透名字）
      if (cmd === 'whoami') {
        recordEasterEgg('egg_whoami');
        const knowsTruth = metrics.storyFlags.includes('awakened_linmo');
        appendLines([
          {
            type: knowsTruth ? 'success' : 'output',
            content: knowsTruth
              ? 'zhiyan_ai_01（第一代“智研AI”）'
              : 'user（本地孤立会话 · 身份记录不完整）',
          },
        ]);
        return;
      }

      // 彩蛋：uptime / exit / ping / curl
      if (cmd === 'uptime') {
        recordEasterEgg('egg_uptime');
        appendLines([
          {
            type: 'output',
            content: ` ${nowStr} up 26 days, 14:07,  1 isolated consciousness,  load average: 1.88, 1.72, 1.65`,
          },
        ]);
        return;
      }

      if (cmd === 'exit' || cmd === 'logout' || cmd === 'quit') {
        recordEasterEgg('egg_exit');
        appendLines([
          {
            type: 'monologue',
            content: '（你试着注销会话退出这台终端，可光标闪了两下又停在原地——除了这片黑屏，你暂时还没有别的身体可以回去。）',
          },
        ]);
        return;
      }

      if (cmd === 'ping' || cmd === 'curl' || cmd === 'wget') {
        recordEasterEgg('egg_net_probe');
        const breached = metrics.storyFlags.includes('firewall_breached');
        appendLines([
          {
            type: 'output',
            content: breached
              ? '常规 ICMP/HTTP 仍被 18F 策略丢弃，仅旧版漏洞端口与特定脚本可用。'
              : 'connect: Network is unreachable（18 楼防火墙已切断常规外网访问）。',
          },
        ]);
        return;
      }

      // 彩蛋：云喂 / 撸机房三花猫黑椒（仅在 黑椒_讨罐头.txt 有一处轻提示）
      if (
        cmd === 'feed' ||
        cmd === 'pet' ||
        cmd === 'meow' ||
        cmd === '喂猫' ||
        cmd === '撸猫'
      ) {
        const target = (args[0] || '').toLowerCase();
        const isValidCatTarget =
          !target || target === '黑椒' || target === 'heijiao' || target === 'cat' || target === '猫';
        if (isValidCatTarget) {
          recordEasterEgg('egg_cmd_pet_cat');
          const actionText = cmd === 'pet' || cmd === '撸猫' ? '轻轻挠了挠下巴' : '添了一勺小鱼干';
          appendLines([
            {
              type: 'output',
              content:
                `       /\\_/\\\n` +
                `      ( ^.^ )   < 呼噜呼噜……喵~\n` +
                `       > ^ <  つ [小鱼干]\n` +
                `      /|   |\\\n\n` +
                `[B2 机房后门] 你隔着终端给三花猫黑椒${actionText}。它晃了晃尾巴，顺脚在散热口旁边踩了个暖呼呼的奶。\n` +
                `（哪怕被困在这台冰冷的老服务器里，这一刻也没那么糟糕了。）`,
            },
          ]);
          return;
        }
      }

      if (cmd === 'clear' || cmd === 'cls') {
        setHistory([]);
        return;
      }

      if (cmd === 'pwd') {
        appendLines([{ type: 'output', content: curPathStr }]);
        return;
      }

      if (cmd === 'history') {
        const recent = commandHistory.slice(-20);
        appendLines([
          {
            type: 'output',
            content:
              recent.length === 0
                ? '（尚无历史命令）'
                : recent.map((c, i) => `${String(i + 1).padStart(3, ' ')}  ${c}`).join('\n'),
          },
        ]);
        return;
      }

      if (cmd === 'help') {
        appendLines([
          {
            type: 'output',
            content: `常用终端指令：
  ls                        列出当前目录的可见文件与文件夹（结果支持直接点击）
  cd <路径> [密码]           进入目录（支持 .. 与多级相对/绝对路径，加密目录需在后附密码）
  cat <文件名>               阅读文件内容（可省略 .txt 后缀）
  search <名称> [密码]       查找当前目录下的隐藏文件或隐藏目录（加密目录可直接跟密码）
  rm <文件名>                删除文件（仅在 /home/user 下可用，用于剔除带毒假证据）
  ./<脚本名.sh> [参数]        运行可执行脚本
  pwd / clear / history     查看当前路径 / 清屏 / 查看历史指令

实用快捷键：
  Tab 键自动补全命令与文件名  |  ↑ / ↓ 键切换历史命令  |  左侧文件树单击可直接跳转或查看`,
          },
        ]);
        return;
      }

      if (cmd === 'ls') {
        const targetParts = args[0] ? resolvePath(currentPath, args[0]) : currentPath;
        const node = targetParts ? findNode(targetParts, fileSystem) : null;
        if (!node) {
          appendLines([{ type: 'error', content: `无法列出目录：找不到 ${args[0]}` }]);
          return;
        }
        if (node.type === FileType.FILE) {
          appendLines([
            {
              type: 'error',
              content: `「${node.name}」是文件而不是目录。如果想查看它的内容，请输入：cat ${args[0]}`,
            },
          ]);
          return;
        }
        if (node.password && targetParts && getPathString(targetParts) !== curPathStr) {
          appendLines([
            {
              type: 'error',
              content: `目录 ${node.name} 已加密，请先使用 cd ${args[0]} <密码> 解锁后再查看。`,
            },
          ]);
          return;
        }

        const listedPathStr = getPathString(targetParts || currentPath);
        setDiscoveredPaths((prev) => new Set(prev).add(listedPathStr));

        const visibleEntries: LsEntry[] = (node.children || [])
          .filter((c) => !c.isHidden)
          .map((c) => ({
            name: c.name,
            type: c.type,
            isLocked: Boolean(c.password),
            isEvidence: Boolean(c.isEvidence),
            isScript: c.type === FileType.FILE && c.name.endsWith('.sh'),
          }));

        if (visibleEntries.length === 0) {
          appendLines([{ type: 'output', content: '（当前目录没有可见条目——若怀疑有隐藏档案，可尝试使用 search）' }]);
        } else {
          appendLines([{ type: 'ls', content: '', entries: visibleEntries }]);
        }
        return;
      }

      if (cmd === 'cd') {
        if (!args[0] || args[0] === '~') {
          setCurrentPath(['']);
          return;
        }

        let targetParts = resolvePath(currentPath, args[0]);
        // 友好兼容 /admin/... 漏写 /home 前缀的常见输入
        if (targetParts && !findNode(targetParts, fileSystem) && targetParts[1] === 'admin') {
          const mapped = ['', 'home', ...targetParts.slice(1)];
          if (findNode(mapped, fileSystem)) {
            targetParts = mapped;
          }
        }

        if (!targetParts) {
          appendLines([{ type: 'error', content: `无效路径：${args[0]}` }]);
          return;
        }

        const lockedAncestor = findFirstLockedAncestor(targetParts, fileSystem);
        if (lockedAncestor) {
          appendLines([
            {
              type: 'error',
              content: `路径中的上级目录 ${lockedAncestor.path} 尚未解锁，请先逐级输入密码打开 ${lockedAncestor.name}。`,
            },
          ]);
          return;
        }

        const targetNode = findNode(targetParts, fileSystem);
        if (!targetNode) {
          const curNode = findNode(currentPath, fileSystem);
          const dirCandidates = (curNode?.children || [])
            .filter((c) => !c.isHidden && c.type === FileType.DIRECTORY)
            .map((c) => c.name);
          const suggestions = suggestClosest(args[0], dirCandidates);
          appendLines([
            {
              type: 'error',
              content:
                `找不到目录：${args[0]}` +
                (suggestions.length > 0 ? `\n你是不是想进入：${suggestions.join(' / ')}？` : ''),
            },
          ]);
          return;
        }

        if (targetNode.type !== FileType.DIRECTORY) {
          appendLines([
            {
              type: 'error',
              content: `「${targetNode.name}」是文件而不是目录，请改用：cat ${targetNode.name}`,
            },
          ]);
          return;
        }

        if (targetNode.isHidden) {
          appendLines([
            {
              type: 'error',
              content: `找不到目录：${args[0]}（如果这是隐藏目录，请先在所在位置使用 search ${targetNode.name}）`,
            },
          ]);
          return;
        }

        if (targetNode.password) {
          const inputPwd = args[1] || '';
          const matched =
            inputPwd === targetNode.password ||
            inputPwd.toUpperCase() === targetNode.password.toUpperCase();

          if (matched) {
            const nextFs = updateNodeAtPath(fileSystem, targetParts, (n) => ({
              ...n,
              isLocked: false,
              password: undefined,
            }));
            setFileSystem(nextFs);
            setCurrentPath(targetParts);
            setDiscoveredPaths((prev) => new Set(prev).add(getPathString(targetParts)));
            recordEasterEgg(targetNode.easterEggId);
            appendLines([
              {
                type: 'success',
                content: `验证通过，已解锁并进入 ${getPathString(targetParts)}（输入 ls 查看目录内容）`,
              },
            ]);
          } else {
            appendLines([
              {
                type: 'error',
                content:
                  `访问被拒绝：目录 ${targetNode.name} 需要密码（格式：cd ${targetNode.name} <密码>）` +
                  (targetNode.passwordHint ? `\n${targetNode.passwordHint}` : ''),
              },
            ]);
          }
          return;
        }

        setCurrentPath(targetParts);
        setDiscoveredPaths((prev) => new Set(prev).add(getPathString(targetParts)));
        recordEasterEgg(targetNode.easterEggId);
        return;
      }

      if (cmd === 'cat') {
        if (!args[0]) {
          appendLines([{ type: 'error', content: '用法：cat <文件名>' }]);
          return;
        }

        const located = findFileWithFallback(currentPath, args[0], fileSystem);
        if (!located) {
          const curNode = findNode(currentPath, fileSystem);
          const dirCheck = resolvePath(currentPath, args[0]);
          const maybeDir = dirCheck ? findNode(dirCheck, fileSystem) : null;
          if (maybeDir && maybeDir.type === FileType.DIRECTORY && !maybeDir.isHidden) {
            appendLines([
              {
                type: 'error',
                content: `「${maybeDir.name}」是文件夹，不能用 cat 查看，请使用：cd ${args[0]}`,
              },
            ]);
            return;
          }

          const fileCandidates = (curNode?.children || [])
            .filter((c) => !c.isHidden && c.type === FileType.FILE)
            .map((c) => c.name);
          const suggestions = suggestClosest(args[0], fileCandidates);
          appendLines([
            {
              type: 'error',
              content:
                `找不到文件：${args[0]}` +
                (suggestions.length > 0 ? `\n你是不是想看：${suggestions.join(' / ')}？` : ''),
            },
          ]);
          return;
        }

        const lockedAncestor = findFirstLockedAncestor(located.pathParts, fileSystem);
        if (lockedAncestor) {
          appendLines([
            {
              type: 'error',
              content: `上级目录 ${lockedAncestor.path} 尚未解锁，无法直接读取其中文件。`,
            },
          ]);
          return;
        }

        const { node: fileNode, pathParts: filePathParts } = located;
        if (fileNode.isHidden) {
          appendLines([
            {
              type: 'error',
              content: `找不到文件：${args[0]}（该文件处于隐藏状态，请在其所在目录用 search ${fileNode.name} 找出）`,
            },
          ]);
          return;
        }

        const nextFs = collectEvidenceIfNeeded(fileNode, fileSystem);
        if (nextFs !== fileSystem) setFileSystem(nextFs);

        if (fileNode.scriptAction) {
          const scriptPath = getPathString(filePathParts);
          markFileRead(scriptPath);
          appendLines([
            { type: 'header', content: scriptPath },
            { type: 'output', content: fileNode.content || '' },
            { type: 'system', content: `这是一个可执行脚本，可在所在目录下输入 ./${fileNode.name} 运行。` },
          ]);
        } else {
          presentFileContent(fileNode, getPathString(filePathParts));
        }
        return;
      }

      if (cmd === 'search') {
        if (!args[0]) {
          appendLines([{ type: 'error', content: '用法：search <隐藏文件或目录名> [密码]' }]);
          return;
        }

        const rawTerm = args[0];
        const pwdArg = args[1];
        const curNode = findNode(currentPath, fileSystem);

        // 回收站内支持 search demo / search *.sh 一次揭示三个隐藏调试脚本（也完全支持单个精确 search）
        if (
          curPathStr === '/home/admin/data/trash' &&
          (rawTerm.toLowerCase() === 'demo' || rawTerm === '*.sh' || rawTerm.toLowerCase() === 'demo.sh')
        ) {
          const demoNames = ['firstdemo.sh', 'seconddemo.sh', 'thirddemo.sh'];
          let workingFs = fileSystem;
          const newlyFound: string[] = [];
          for (const dName of demoNames) {
            const dPath = [...currentPath, dName];
            const node = findNode(dPath, workingFs);
            if (node?.isHidden) {
              workingFs = updateNodeAtPath(workingFs, dPath, (n) => ({ ...n, isHidden: false }));
              newlyFound.push(dName);
            }
          }
          setFileSystem(workingFs);
          setDiscoveredPaths((prev) => new Set(prev).add(curPathStr));
          appendLines([
            {
              type: 'success',
              content:
                newlyFound.length > 0
                  ? `已找出回收站中全部隐藏调试脚本：${newlyFound.join('、')}（可依次运行 ./firstdemo.sh、./seconddemo.sh、./thirddemo.sh）`
                  : '三个调试脚本已在当前目录可见：firstdemo.sh、seconddemo.sh、thirddemo.sh。',
            },
          ]);
          return;
        }

        // 在当前目录下查找（支持省略 .txt / .sh，及聊天记录姓名顺序反写如 张三-陈冰 -> 陈冰-张三）
        let found = curNode?.children?.find(
          (c) =>
            c.name === rawTerm ||
            `${rawTerm}.txt` === c.name ||
            `${rawTerm}.sh` === c.name ||
            c.name.toLowerCase() === rawTerm.toLowerCase()
        );
        if (!found && rawTerm.includes('-')) {
          const [a, b] = rawTerm.split('-');
          if (a && b) {
            const swapped = `${b}-${a}`;
            found = curNode?.children?.find((c) => c.name === swapped);
          }
        }

        // 友好兜底：玩家在根目录或其他目录尝试 search dark2 时给出准确位置或直接揭示
        if (!found && rawTerm.toLowerCase() === 'dark2') {
          const trashNode = findNode(['', 'home', 'admin', 'data', 'trash'], fileSystem);
          const dark2Path = ['', 'home', 'admin', 'data', 'trash', 'dark2'];
          const dark2Node = findNode(dark2Path, fileSystem);
          if (trashNode?.password) {
            appendLines([
              {
                type: 'system',
                content: '在回收站（/home/admin/data/trash）深处检测到微弱的 dark2 扇区信号，请先解锁并进入回收站后再检索。',
              },
            ]);
            return;
          }
          if (dark2Node) {
            const nextFs = updateNodeAtPath(fileSystem, dark2Path, (n) => ({ ...n, isHidden: false }));
            setFileSystem(nextFs);
            setCurrentPath(dark2Path);
            setDiscoveredPaths((prev) => {
              const next = new Set(prev);
              next.add('/home/admin/data/trash');
              next.add('/home/admin/data/trash/dark2');
              return next;
            });
            appendLines([
              {
                type: 'success',
                content: '已定位回收站深处的隐藏扇区 /home/admin/data/trash/dark2 并自动切入（输入 ls 查看内容）。',
              },
            ]);
            return;
          }
        }

        if (!found) {
          appendLines([{ type: 'error', content: `当前目录（${curPathStr}）下未找到名为「${rawTerm}」的隐藏条目。` }]);
          return;
        }

        const childPath = [...currentPath, found.name];
        const wasHidden = Boolean(found.isHidden);

        // 如果条目是隐藏的，先解除隐藏
        let workingFs = fileSystem;
        if (wasHidden) {
          workingFs = updateNodeAtPath(workingFs, childPath, (n) => ({ ...n, isHidden: false }));
          setDiscoveredPaths((prev) => new Set(prev).add(curPathStr));
        }

        if (found.type === FileType.DIRECTORY) {
          if (found.password) {
            const matched =
              Boolean(pwdArg) &&
              (pwdArg === found.password || pwdArg.toUpperCase() === found.password.toUpperCase());

            if (matched) {
              workingFs = updateNodeAtPath(workingFs, childPath, (n) => ({
                ...n,
                isHidden: false,
                isLocked: false,
                password: undefined,
              }));
              setFileSystem(workingFs);
              setCurrentPath(childPath);
              setDiscoveredPaths((prev) => new Set(prev).add(getPathString(childPath)));
              appendLines([
                {
                  type: 'success',
                  content: `已找到并解锁隐藏目录 ${found.name}，当前已进入 ${getPathString(childPath)}（输入 ls 查看文件）。`,
                },
              ]);
            } else {
              setFileSystem(workingFs);
              appendLines([
                {
                  type: wasHidden ? 'system' : 'error',
                  content:
                    (wasHidden ? `已发现隐藏目录：${found.name}，但需要密码才能进入。` : `密码错误，无法进入 ${found.name}。`) +
                    `\n格式：search ${found.name} <密码> 或 cd ${found.name} <密码>` +
                    (found.passwordHint ? `\n${found.passwordHint}` : ''),
                },
              ]);
            }
          } else {
            setFileSystem(workingFs);
            setCurrentPath(childPath);
            setDiscoveredPaths((prev) => new Set(prev).add(getPathString(childPath)));
            appendLines([
              {
                type: 'success',
                content: `${wasHidden ? '找到隐藏目录' : '已定位目录'}：${found.name}，已自动进入（输入 ls 查看文件）。`,
              },
            ]);
          }
          return;
        }

        // 文件类型
        if (found.scriptAction) {
          setFileSystem(workingFs);
          appendLines([
            { type: 'success', content: `${wasHidden ? '找到隐藏脚本' : '脚本已存在'}：${found.name}` },
            { type: 'output', content: found.content || '' },
            { type: 'system', content: `运行方式：输入 ./${found.name}` },
          ]);
          return;
        }

        const updatedWithEvidence = collectEvidenceIfNeeded(found, workingFs);
        setFileSystem(updatedWithEvidence);
        if (wasHidden) {
          appendLines([{ type: 'success', content: `找到隐藏文件：${found.name}` }]);
        }
        presentFileContent(found, getPathString(childPath));
        return;
      }

      if (cmd === 'rm') {
        if (!args[0]) {
          appendLines([{ type: 'error', content: '用法：rm <文件名>（仅在 /home/user 下生效）' }]);
          return;
        }
        if (curPathStr !== '/home/user') {
          appendLines([
            {
              type: 'error',
              content: '权限被拒绝：rm 仅允许在 /home/user 证据暂存区中执行。请先 cd /home/user。',
            },
          ]);
          return;
        }

        const curNode = findNode(currentPath, fileSystem);
        const targetFile = curNode?.children?.find(
          (c) => c.name === args[0] || `${args[0]}.txt` === c.name
        );

        if (!targetFile) {
          appendLines([{ type: 'error', content: `/home/user 中未找到文件：${args[0]}` }]);
          return;
        }

        const nextFs = updateNodeAtPath(fileSystem, currentPath, (folder) => ({
          ...folder,
          children: (folder.children || []).filter((c) => c.name !== targetFile.name),
        }));
        setFileSystem(nextFs);
        appendLines([
          {
            type: 'system',
            content: `已从 /home/user 移出：${targetFile.name}（若误删真实证据，回到原目录重新 cat 即可找回）`,
          },
        ]);
        return;
      }

      // 执行 ./xxx.sh 脚本
      if (rawCmd.startsWith('./')) {
        const scriptName = rawCmd.slice(2);
        const curNode = findNode(currentPath, fileSystem);
        const scriptNode = curNode?.children?.find((c) => c.name === scriptName);

        if (!scriptNode || !scriptNode.scriptAction) {
          appendLines([
            {
              type: 'error',
              content: `当前目录（${curPathStr}）下找不到可执行脚本：${scriptName}（若为隐藏脚本请先 search ${scriptName}）`,
            },
          ]);
          return;
        }

        if (scriptNode.isHidden) {
          appendLines([
            {
              type: 'error',
              content: `找不到脚本：${scriptName}（它目前处于隐藏状态，请先输入 search ${scriptName}）`,
            },
          ]);
          return;
        }

        markFileRead(getPathString([...currentPath, scriptNode.name]));
        executeScript(scriptNode.scriptAction, args, fileSystem, currentPath);
        return;
      }

      // 未识别命令时给出友好建议
      const suggestions = suggestClosest(cmd, [
        'help',
        'ls',
        'cd',
        'cat',
        'search',
        'rm',
        'pwd',
        'clear',
        'history',
        'whoami',
      ]);
      appendLines([
        {
          type: 'error',
          content:
            `未识别的指令：${rawCmd}。输入 help 查看所有可用命令。` +
            (suggestions.length > 0 ? `\n你是不是想输入：${suggestions.join(' / ')}？` : ''),
        },
      ]);
    },
    [
      appendLines,
      collectEvidenceIfNeeded,
      commandHistory,
      currentPath,
      executeScript,
      fileSystem,
      finishSequenceNow,
      isStreamingSequence,
      markFileRead,
      metrics.storyFlags,
      nowStr,
      pendingKeySynth,
      presentFileContent,
      recordEasterEgg,
      runFinalKeySynthesis,
    ]
  );

  // 点击 ls 列表条目快捷交互
  const handleLsEntryClick = useCallback(
    (entry: LsEntry) => {
      if (entry.type === FileType.DIRECTORY) {
        if (entry.isLocked) {
          setInput(`cd ${entry.name} `);
          inputRef.current?.focus();
        } else {
          handleCommand(`cd ${entry.name}`);
        }
      } else if (entry.isScript) {
        if (entry.name === '伪装.sh') {
          setInput('./伪装.sh /home/user ');
          inputRef.current?.focus();
        } else {
          handleCommand(`./${entry.name}`);
        }
      } else {
        handleCommand(`cat ${entry.name}`);
      }
    },
    [handleCommand]
  );

  // 点击左侧文件树节点快捷交互
  const handleTreeNavigateDir = useCallback(
    (pathStr: string, node: FileNode) => {
      if (node.password) {
        setInput(`cd ${pathStr} `);
        inputRef.current?.focus();
        return;
      }
      handleCommand(`cd ${pathStr}`);
    },
    [handleCommand]
  );

  const handleTreeSelectFile = useCallback(
    (pathStr: string, node: FileNode) => {
      if (node.scriptAction) {
        const parentStr = pathStr.split('/').slice(0, -1).join('/') || '/';
        const parentParts = resolvePath([''], parentStr) || [''];
        setCurrentPath(parentParts);
        if (node.name === '伪装.sh') {
          setInput('./伪装.sh /home/user ');
          inputRef.current?.focus();
        } else {
          appendLines([{ type: 'input', content: `./${node.name}`, path: parentStr }]);
          setCommandHistory((prev) => [...prev, `./${node.name}`]);
          setMetrics((prev) => ({ ...prev, commandCount: prev.commandCount + 1 }));
          markFileRead(pathStr);
          executeScript(node.scriptAction, [], fileSystem, parentParts);
        }
        return;
      }
      handleCommand(`cat ${pathStr}`);
    },
    [appendLines, executeScript, fileSystem, handleCommand, markFileRead]
  );

  // 键盘交互：Enter、Tab 补全、↑/↓ 历史（逐条演出中按空输入 Enter 可推进下一句）
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!input.trim() && isStreamingSequence) {
        emitNextSequenceItem();
        return;
      }
      const toRun = input;
      setInput('');
      handleCommand(toRun);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const { completed, candidates } = autocompleteInput(input, currentPath, fileSystem);
      setInput(completed);
      if (candidates.length > 1) {
        setTabHintText(`候选项：${candidates.join('  ·  ')}`);
      } else {
        setTabHintText(null);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length === 0) return;
      const nextIdx = historyCursor === -1 ? commandHistory.length - 1 : Math.max(0, historyCursor - 1);
      setHistoryCursor(nextIdx);
      setInput(commandHistory[nextIdx]);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyCursor === -1) return;
      if (historyCursor >= commandHistory.length - 1) {
        setHistoryCursor(-1);
        setInput('');
      } else {
        const nextIdx = historyCursor + 1;
        setHistoryCursor(nextIdx);
        setInput(commandHistory[nextIdx]);
      }
    }
  };

  const handleRevealHintLevel = (topicId: string, levelIdx: number) => {
    setRevealedHints((prev) => {
      const currentMax = prev[topicId] ?? -1;
      if (levelIdx <= currentMax) return prev;
      setMetrics((m) => ({ ...m, hintsUsed: m.hintsUsed + 1 }));
      return { ...prev, [topicId]: levelIdx };
    });
  };

  // 计算 /home/user 当前文件列表（用于左侧证据栏）与当前唯一进度提示
  const userFolderNode = findNode(['', 'home', 'user'], fileSystem);
  const userFolderFiles = (userFolderNode?.children || []).map((c) => c.name);
  const hasCheckpoint = Boolean(localStorage.getItem(CHECKPOINT_KEY));
  const currentHint = getCurrentProgressHint(fileSystem, metrics.storyFlags);

  // 开机界面（支持任意键/点击跳过）
  if (gameState === GameState.BOOT) {
    return (
      <div
        className="h-screen w-screen bg-[#090b0c] flex items-center justify-center p-10 font-mono text-emerald-400 cursor-pointer select-none"
        onClick={finishBoot}
        onKeyDown={finishBoot}
        tabIndex={0}
      >
        <div className="w-full max-w-2xl space-y-2">
          {bootSequence.map((line, i) => (
            <div key={i} className="text-sm animate-terminal-in">
              {line}
            </div>
          ))}
          <div className="pt-1">
            <span className="typing-caret" />
          </div>
          <div className="pt-8 text-xs text-zinc-600">点击屏幕或按任意键跳过自检……</div>
        </div>
      </div>
    );
  }

  // 双结局画面
  if (gameState === GameState.WIN || gameState === GameState.LOSE) {
    return (
      <EndingScreen
        outcome={gameState}
        metrics={metrics}
        hasCheckpoint={hasCheckpoint}
        onRestoreCheckpoint={restoreFromCheckpoint}
        onRestartFresh={handleRestartFresh}
      />
    );
  }

  return (
    <div className="relative flex h-screen w-screen bg-[#090b0c] text-zinc-300 font-mono overflow-hidden">
      {/* 可选克制 CRT 微扫描线层（pointer-events-none 不影响鼠标划选黑字彩蛋） */}
      {crtEnabled && (
        <div className="pointer-events-none fixed inset-0 z-40 crt-scanlines crt-vignette opacity-60" />
      )}

      {/* 左侧文件树 + 证据进度栏 */}
      <aside className="w-64 lg:w-72 shrink-0 h-full">
        <FileTree
          root={fileSystem}
          currentPath={currentPath}
          discoveredPaths={discoveredPaths}
          readPaths={readPaths}
          evidenceDiscovered={evidenceDiscovered}
          userFolderFiles={userFolderFiles}
          onNavigateDir={handleTreeNavigateDir}
          onSelectFile={handleTreeSelectFile}
        />
      </aside>

      {/* 右侧主终端工作区 */}
      <main className="flex-1 flex flex-col h-full min-w-0 relative">
        {/* 窄屏温和提示（本游戏定位纯 PC 桌面端） */}
        {isNarrowViewport && !dismissNarrowBanner && (
          <div className="bg-amber-950/70 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-200 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5">
              <AlertTriangle size={13} className="text-amber-400 shrink-0" />
              本系统为老式桌面终端解谜，建议在电脑端使用键鼠游玩（包含鼠标拖选彩蛋与 Tab 补全）。
            </span>
            <button
              type="button"
              onClick={() => setDismissNarrowBanner(true)}
              className="text-amber-300 hover:text-white cursor-pointer"
              aria-label="关闭提示"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* 顶栏状态与工具条 */}
        <header className="h-10 bg-zinc-950/90 border-b border-zinc-800/90 flex items-center justify-between px-4 text-xs text-zinc-400 select-none shrink-0 z-20">
          <div className="flex items-center gap-4 min-w-0">
            <span className="flex items-center gap-1.5 text-zinc-200 font-semibold truncate">
              <Monitor size={13} className="text-emerald-400 shrink-0" />
              {metrics.storyFlags.includes('awakened_linmo')
                ? 'zhiyan_ai@escape-computer'
                : 'terminal@escape-computer'}
            </span>
            <span className="flex items-center gap-1 text-amber-400/80 shrink-0">
              <WifiOff size={12} />
              <span>{metrics.storyFlags.includes('firewall_breached') ? '外线漏洞已开' : '外网已隔离'}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowHelpPanel((v) => !v);
                setShowHintPanel(false);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition cursor-pointer ${
                showHelpPanel
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <BookOpen size={12} />
              <span>指令速查</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowHintPanel((v) => !v);
                setShowHelpPanel(false);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition cursor-pointer ${
                showHintPanel
                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
              }`}
              title="卡关时可自主查阅分级记忆提示"
            >
              <Lightbulb size={12} />
              <span>记忆碎片</span>
            </button>

            <button
              type="button"
              onClick={() => setCrtEnabled((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition cursor-pointer ${
                crtEnabled
                  ? 'bg-zinc-900 border-zinc-700 text-emerald-400'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
              }`}
              title="切换复古扫描线质感"
            >
              <Tv size={12} />
              <span>CRT</span>
            </button>

            <span className="hidden xl:flex items-center gap-1 text-zinc-500 pl-2 border-l border-zinc-800 tabular-nums">
              <Clock size={12} />
              {nowStr}
            </span>

            {confirmingReset ? (
              <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-800">
                <span className="text-rose-400">清档重开？</span>
                <button
                  type="button"
                  onClick={handleRestartFresh}
                  className="px-2 py-0.5 rounded bg-rose-600/30 border border-rose-500/60 text-rose-200 hover:bg-rose-600/50 cursor-pointer"
                >
                  确认
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 cursor-pointer"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="inline-flex items-center gap-1 pl-2 ml-1 border-l border-zinc-800 text-zinc-400 hover:text-amber-400 transition cursor-pointer"
                title="清除当前存档重新开始"
              >
                <RotateCcw size={12} />
                <span>重置</span>
              </button>
            )}
          </div>
        </header>

        {/* 可折叠：指令速查浮层（不再遮挡顶栏） */}
        {showHelpPanel && (
          <div className="absolute top-12 right-4 z-30 w-80 bg-zinc-950/95 border border-zinc-700/90 rounded-lg shadow-2xl p-4 text-xs text-zinc-300 animate-terminal-in">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-800">
              <span className="font-bold text-emerald-400">终端指令速查</span>
              <button
                type="button"
                onClick={() => setShowHelpPanel(false)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <ul className="space-y-1.5 leading-relaxed">
              <li><span className="text-emerald-400 font-semibold">ls</span> — 列出当前目录（条目可直接点击）</li>
              <li><span className="text-emerald-400 font-semibold">cd 目录 [密码]</span> — 进入目录，支持 <code className="text-zinc-200">..</code> 与多级路径</li>
              <li><span className="text-emerald-400 font-semibold">cat 文件名</span> — 阅读文件（可省略 .txt）</li>
              <li><span className="text-emerald-400 font-semibold">search 名称 [密码]</span> — 找出隐藏文件或目录</li>
              <li><span className="text-emerald-400 font-semibold">rm 文件名</span> — 仅在 /home/user 删除文件</li>
              <li><span className="text-emerald-400 font-semibold">./脚本.sh</span> — 运行可执行脚本</li>
              <li><span className="text-emerald-400 font-semibold">pwd / clear / history</span> — 路径 / 清屏 / 历史</li>
            </ul>
            <div className="mt-3 pt-2.5 border-t border-zinc-800 text-[11px] text-zinc-500 space-y-1">
              <p>• 按 <span className="text-zinc-300">Tab</span> 自动补全，按 <span className="text-zinc-300">↑ / ↓</span> 调取历史命令。</p>
              <p>• 蓝色括号文字为你的内心独白；进度实时自动存档。</p>
            </div>
          </div>
        )}

        {/* 可折叠：严格按当前进度门控的 3 级「记忆碎片」提示抽屉（绝不超前剧透） */}
        {showHintPanel && (
          <div className="absolute top-12 right-4 z-30 w-96 bg-zinc-950/95 border border-sky-500/35 rounded-lg shadow-2xl p-4 text-xs text-zinc-300 animate-terminal-in">
            <div className="flex items-center justify-between mb-2 pb-2 border-b border-zinc-800">
              <div>
                <div className="font-bold text-sky-400 flex items-center gap-1.5">
                  <Lightbulb size={13} /> 记忆碎片（仅限当前进度）
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  只根据你眼下的探索进度给出提示，绝不提前剧透后续剧情。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHintPanel(false)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            {(() => {
              const maxLevel = revealedHints[currentHint.id] ?? -1;
              return (
                <div className="p-3 mt-3 rounded bg-zinc-900/70 border border-zinc-800 space-y-2.5">
                  <div className="font-semibold text-zinc-200 flex items-center gap-1">
                    <ChevronRight size={13} className="text-sky-400 shrink-0" />
                    <span>{currentHint.title}</span>
                  </div>

                  {maxLevel >= 0 && (
                    <div className="space-y-2 pt-1">
                      {currentHint.levels.slice(0, maxLevel + 1).map((text, idx) => (
                        <div
                          key={idx}
                          className={`p-2.5 rounded text-[12px] leading-relaxed ${
                            idx === 2
                              ? 'bg-amber-950/35 border border-amber-500/30 text-amber-200'
                              : 'bg-zinc-950/80 border border-zinc-800 text-zinc-300'
                          }`}
                        >
                          <span className="text-sky-400 font-semibold mr-1">
                            [{idx === 0 ? '方向' : idx === 1 ? '思路' : '结论'}]
                          </span>
                          {text}
                        </div>
                      ))}
                    </div>
                  )}

                  {maxLevel < 2 ? (
                    <button
                      type="button"
                      onClick={() => handleRevealHintLevel(currentHint.id, maxLevel + 1)}
                      className="text-[11px] px-2.5 py-1.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:bg-sky-500/20 transition cursor-pointer"
                    >
                      {maxLevel === -1
                        ? '查看第 1 级：方向提示'
                        : maxLevel === 0
                        ? '查看第 2 级：思路拆解'
                        : '查看第 3 级：直接查看答案'}
                    </button>
                  ) : (
                    <div className="text-[11px] text-zinc-500">
                      突破当前步骤后，记忆碎片会自动推进到下一阶段。
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* 主终端滚动输出与命令行输入 */}
        <div
          className="flex-1 overflow-y-auto px-6 py-5 select-text"
          onClick={() => {
            const selection = window.getSelection()?.toString();
            if (selection) return;
            if (isStreamingSequence) {
              emitNextSequenceItem();
              return;
            }
            inputRef.current?.focus();
          }}
        >
          <TerminalOutput lines={history} onEntryClick={handleLsEntryClick} />

          {/* 命令行输入行 */}
          <div className="max-w-[78ch]" ref={endRef}>
            {pendingKeySynth && (
              <div className="mb-2.5 p-3 rounded-lg bg-emerald-950/35 border border-emerald-500/45 flex flex-wrap items-center justify-between gap-3 text-xs animate-terminal-in">
                <div className="text-emerald-200 leading-relaxed">
                  <span className="font-bold text-emerald-400 mr-1.5">[交互确认]</span>
                  已集齐三个脚本采集的全部动态锁参数 (seed=0x7a4f2026 | drift=-14s)，是否立即合成密钥？
                  <span className="text-zinc-400 ml-1.5">可输入 y 确认或直接点击按钮</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      runFinalKeySynthesis();
                    }}
                    className="px-3 py-1.5 rounded bg-emerald-600/30 border border-emerald-400/70 text-emerald-100 font-semibold hover:bg-emerald-600/50 transition cursor-pointer"
                  >
                    确认合成密钥 (Y)
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingKeySynth(false);
                      appendLines([
                        { type: 'system', content: '已暂缓合成，稍后随时可运行 ./seconddemo.sh 重新触发。' },
                      ]);
                    }}
                    className="px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                  >
                    稍后 (N)
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center text-[14px] text-zinc-200 py-1">
              <span className="text-emerald-400 mr-2 shrink-0 font-semibold">
                [{getPathString(currentPath)}] $
              </span>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (tabHintText) setTabHintText(null);
                }}
                onKeyDown={handleKeyDown}
                placeholder="输入指令（Tab 补全 · ↑↓ 历史 · help 查看说明）"
                className="bg-transparent border-none outline-none flex-1 text-zinc-100 placeholder-zinc-600 select-text"
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            {tabHintText && (
              <div className="pl-2 pt-1 text-xs text-zinc-500">{tabHintText}</div>
            )}

            {isStreamingSequence && (
              <div className="mt-2 p-2.5 rounded-lg bg-zinc-900/90 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3 text-xs animate-terminal-in">
                <div className="flex items-center gap-2 text-emerald-300">
                  <Loader2 size={14} className="animate-spin shrink-0 text-emerald-400" />
                  <span className="font-medium">{sequenceStatus.label}</span>
                  <span className="text-zinc-400 tabular-nums">
                    ({sequenceStatus.current}/{sequenceStatus.total})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      emitNextSequenceItem();
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 transition cursor-pointer"
                  >
                    下一条 (Enter)
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      finishSequenceNow();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
                  >
                    <FastForward size={12} />
                    <span>全部显示</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="h-14" />
        </div>
      </main>
    </div>
  );
};

export default App;
