import { EasterEggMeta, FileNode, HintTopic } from './types';
import { findNode } from './fsUtils';

export const BOOT_STEPS = [
  'Initializing Kernel...',
  'Loading Drivers...',
  'Mounting File System...',
  'Checking Memory...',
  'System OK.',
  'Welcome to Linux Terminal OS v0.9.2',
];

/**
 * 严格按玩家当前真实进度返回【唯一一条】当前阶段的提示主题，
 * 绝不展示任何后续阶段的标题或剧透词。
 */
export function getCurrentProgressHint(
  fileSystem: FileNode,
  storyFlags: string[]
): HintTopic {
  const homeNode = findNode(['', 'home'], fileSystem);
  if (homeNode?.password) {
    return {
      id: 'stage_home',
      title: '起步：离开起点，进入 /home',
      levels: [
        '先看看根目录里有什么不用密码就能打开的文件夹，或者直接回头看看开机自检出来的独白。',
        '/tmp/start.txt 里已经提到了你隐约记得的初始密码。',
        '/home 的密码是 0000，输入 cd home 0000 即可进入。',
      ],
    };
  }

  const adminNode = findNode(['', 'home', 'admin'], fileSystem);
  if (adminNode?.password) {
    return {
      id: 'stage_admin',
      title: '当前进展：打开 /home/admin',
      levels: [
        '先把 /home 里的三份文件都用 cat 读完，线索就在日期和日记里。',
        '管理员日记说 admin 密码是公司的成立日期（八位年月日）；证据_1.txt 的日期是 2026年1月19日，当天刚好成立二十周年。',
        '公司成立于 2006年1月19日，输入 cd admin 20060119 即可解锁。',
      ],
    };
  }

  const firewallNode = findNode(['', 'home', 'admin', 'etc', 'firewall'], fileSystem);
  if (firewallNode?.password) {
    return {
      id: 'stage_firewall',
      title: '当前进展：排查防火墙配置',
      levels: [
        '进入 /home/admin/etc，先读 firewall_status 和 firewall_config，留意提示里的隐藏文件。',
        '在 etc 目录下执行 search .env 会拿到一串按 4 位隔开的二进制数，把它转成十六进制就是密码。',
        '0111 1110 0101 0011 1010 转十六进制是 7E53A，输入 cd firewall 7E53A。',
      ],
    };
  }

  if (!storyFlags.includes('alarm_called')) {
    return {
      id: 'stage_alarm',
      title: '当前进展：利用漏洞联系外界',
      levels: [
        '读完 firewall/config.sys 后，退回上一级 /home/admin/etc。',
        '防火墙漏洞已经找到，脚本文件藏在 etc 目录里，需要用 search 把它找出来。',
        '在 /home/admin/etc 下输入 search 报警.sh，然后运行 ./报警.sh。',
      ],
    };
  }

  const wanglingNode = findNode(['', 'home', 'admin', 'data', 'news', 'wangling'], fileSystem);
  if (wanglingNode?.isHidden || wanglingNode?.password) {
    return {
      id: 'stage_wangling',
      title: '当前进展：调查公司聊天记录与运营目录',
      levels: [
        '先逛逛 /home/admin/data 下的目录，在 chats 里用 search 姓名1-姓名2 翻查聊天记录（可以先看 陈冰-张三）。',
        '用 陈冰-张三、孙小花-张三、楚琪-张三 推算前五名奖金：总额 13600，第2名 4000，楚琪第4名 1300，孙小花第3名比第4名多 1500（2800），第一名王玲是第五名王晓的 10 倍。',
        '王玲奖金为 5000。进入 /home/admin/data/news 输入 search wangling 5000（顺手也别忘了在 chats 查 陈冰-刘青原）。',
      ],
    };
  }

  const zhengNode = findNode(['', 'home', 'admin', 'data', 'news', 'zhengqingqing'], fileSystem);
  const trashNode = findNode(['', 'home', 'admin', 'data', 'trash'], fileSystem);
  if (zhengNode?.isHidden || trashNode?.password) {
    return {
      id: 'stage_trash',
      title: '当前进展：继续追查前任运营与回收站',
      levels: [
        '去 employees_list 里查一下王玲的档案，看看上一任运营是谁，再去 news 目录下找找她的文件夹。',
        '在 news 下输入 search zhengqingqing（离任归档无密码），读里面的通知可知回收站密码和董事长个人有关；去 employees_list 查吴天赐。',
        '吴天赐生日是 19790909，回到 /home/admin/data 输入 cd trash 19790909。',
      ],
    };
  }

  const financeNode = findNode(['', 'home', 'admin', 'data', 'finance'], fileSystem);
  const researchNode = findNode(['', 'home', 'admin', 'data', 'research'], fileSystem);
  if (financeNode?.password || researchNode?.password) {
    return {
      id: 'stage_finance_research',
      title: '当前进展：打开 finance 与 research 目录',
      levels: [
        '回收站里的两封财务部邮件藏着 finance 密码；chats 里林墨和董事长的对话藏着 research 密码。',
        '在 chats 输入 search 林墨-吴天赐 可知 research 密码是林墨名字全拼；算式 红绿绿红 - 绿黄绿 = 黄绿黄 中，“红”只能是 1。',
        'research 密码是 linmo；算式 1221 - 292 = 929，所以 finance 密码是 129。',
      ],
    };
  }

  const darkNode = findNode(['', 'home', 'admin', 'data', 'trash', 'dark'], fileSystem);
  if (darkNode?.password || !storyFlags.includes('awakened_linmo')) {
    return {
      id: 'stage_dark',
      title: '当前进展：打开回收站里的加密目录',
      levels: [
        '把 research 目录里的文件都读完，有一份文件里藏着系统维护员留下的批注。',
        '异常数据.txt 提到回收站里藏了三个隐藏脚本（firstdemo.sh、seconddemo.sh、thirddemo.sh），需要先用 search 找出来并全部运行一遍凑齐参数。',
        '在 /home/admin/data/trash 下 search 并依次运行 ./firstdemo.sh、./seconddemo.sh、./thirddemo.sh，交互确认后即可合成密钥 fygr5673o，然后输入 cd dark fygr5673o。',
      ],
    };
  }

  if (!storyFlags.includes('awakened_wangling')) {
    return {
      id: 'stage_check_evidence',
      title: '当前进展：传输前的最后排查',
      levels: [
        '林墨提醒你传出去前要确认证据有没有被动手脚。回头再把 wangling 目录里的每一份通知仔细看一遍。',
        '打开 wangling/茶水间装修_通知.txt，试着用鼠标拖选文字末尾看起来空白的区域。',
        '拖选反白会看到隐藏文件 王玲日记.txt。在 wangling 下输入 search 王玲日记.txt，再按日记去回收站输入 search dark2。',
      ],
    };
  }

  return {
    id: 'stage_final',
    title: '最终步骤：剔除问题文件并传出证据',
    levels: [
      '读 dark2/fake.txt，先找出哪两条陈述互相矛盾——因为六条里只有一条是假的，剩下四条就一定是真的。',
      '第 1 条和第 4 条矛盾，所以第 2、3、5、6 条必真；由第 2 条和第 5 条推出证据 1、6 都无毒，再结合第 3 条即可唯一锁定两份病毒文件。',
      '带病毒的是 证据_4.txt 和 证据_7.txt。确认其余 6 份真证据都在 /home/user 后，在 /home/user 输入 rm 证据_4.txt 和 rm 证据_7.txt，最后回到 /home/admin/etc 输入 search 伪装.sh 并运行 ./伪装.sh /home/user 猫咪照片/。',
    ],
  };
}

export const WIN_STORY_PARAGRAPHS = [
  '你成功把伪装成“猫咪照片/”的文件发送到了警局。',
  '很快，公司的真面目浮出水面。“灵魂之桥”计划只是吴天赐的敛财工具，他和想实现“永生”的富豪合作，靠研发意识上传技术套取巨额资金并转入海外账户。名下的基金会只是空壳摆设，根本没有那么多绝症患者做志愿者，吴天赐便暗中挑出公司员工伪装成患者，送进实验室做实验。',
  '吴天赐及相关涉案人员入狱后，“未来之星”科技有限公司宣布破产。被关进机房的同事们和老周也都洗清了冤屈，老周第一件事就是回 B2 后门把三花猫“黑椒”抱回了家。',
  '林墨带着科研团队重新创立了一家公司“数字生命”，继续投身于“绝症患者意识上传”的合规研究；同时推出了新一代“智研AI”——小墨，不再只是辅助实验的工具，而是真正拥有独立意识的人工智能。',
  '也许在未来，冷冻技术不再是无奈之选，而是会成为像打针吃药一样寻常的医疗选择。',
];

export const LOSE_STORY_PARAGRAPHS = [
  '你发送的证据文件在半路被公司防火墙拦截了。',
  '原来他们在其中两份文件里提前注入了追踪病毒，只要检测到病毒标记，不管外面伪装成什么文件夹都会立刻触发警报。',
  '很可惜，这一次你失败了。',
];

/** 全部彩蛋与隐藏细节清单（仅收录需主动 search 或输入隐藏指令触发的真彩蛋，共 10 处） */
export const EASTER_EGG_CATALOG: EasterEggMeta[] = [
  // 隐藏支线（4 处）
  {
    id: 'egg_laozhou_profile',
    title: '员工档案：周明远',
    category: '隐藏支线',
    detail: '在 employees_list 中主动搜出夜班运维老周的隐藏档案，补全他的背景故事。',
  },
  {
    id: 'egg_chat_wangxiao',
    title: '摸鱼八卦：孙小花-王晓',
    category: '隐藏支线',
    detail: '在 chats 中搜出配角吐槽保温杯掉漆、茶水间装修与 18 楼动向的隐藏闲聊。',
  },
  {
    id: 'egg_chat_laozhou',
    title: '深夜求助：王玲-周明远',
    category: '隐藏支线',
    detail: '在 chats 中搜出王玲向老周请教隐藏目录，并得知机房三花猫“黑椒”的对话。',
  },
  {
    id: 'egg_chat_chen_wu',
    title: '幕后暗流：陈冰-吴天赐',
    category: '隐藏支线',
    detail: '在 chats 中搜出 12 月底陈冰向吴天赐汇报林墨起疑的反派隐藏密聊。',
  },
  // 终端彩蛋（6 处）
  {
    id: 'egg_cmd_pet_cat',
    title: '云喂黑椒（feed / pet 黑椒）',
    category: '终端彩蛋',
    detail: '在终端输入 feed 黑椒 / pet 黑椒 / meow，隔着屏幕给三花猫黑椒添了一勺猫粮。',
  },
  {
    id: 'egg_sudo',
    title: '越权尝试（sudo）',
    category: '终端彩蛋',
    detail: '试着用 sudo 提权，触发了 18 楼安全策略的冷幽默拦截提示。',
  },
  {
    id: 'egg_whoami',
    title: '我是谁（whoami）',
    category: '终端彩蛋',
    detail: '向终端询问当前身份（唤醒林墨前后会返回截然不同的答案）。',
  },
  {
    id: 'egg_uptime',
    title: '孤立运行时长（uptime）',
    category: '终端彩蛋',
    detail: '发现系统已连续运行 26 天，在线用户数显示着 1 isolated consciousness。',
  },
  {
    id: 'egg_exit',
    title: '试图注销（exit）',
    category: '终端彩蛋',
    detail: '试着退出会话，却意识到除了这片黑屏你暂时还没有别的身体可以回去。',
  },
  {
    id: 'egg_net_probe',
    title: '外网探测（ping / curl）',
    category: '终端彩蛋',
    detail: '尝试探测外部网络连通性，确认 18 楼防火墙封死了全部常规协议。',
  },
];
