import React, { useState } from 'react';
import { FileType, LsEntry, TerminalLine } from '../types';
import { Folder, FileText, Lock, Terminal, Copy, Check, ShieldAlert, Sparkles } from 'lucide-react';

interface TerminalOutputProps {
  lines: TerminalLine[];
  onEntryClick?: (entry: LsEntry) => void;
}

const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="ml-3 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs hover:bg-emerald-500/25 transition cursor-pointer"
      title="复制密钥到剪贴板"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      <span>{copied ? '已复制' : '复制'}</span>
    </button>
  );
};

const TerminalOutput: React.FC<TerminalOutputProps> = ({ lines, onEntryClick }) => {
  const renderRichText = (text: string) => {
    // 仅把中文全角括号（...）渲染为蓝色的主角“自我想法”；半角 (...) 保留为代码/系统日志原色
    const parts = text.split(/(\n|\[\[HIDDEN:.*?\]\]|（[^）]*）)/g);
    return parts.map((part, index) => {
      if (!part) return null;
      if (part === '\n') return <br key={index} />;

      const hiddenMatch = part.match(/^\[\[HIDDEN:(.*)\]\]$/s);
      if (hiddenMatch) {
        return (
          <span key={index} className="hidden-secret-text">
            {hiddenMatch[1]}
          </span>
        );
      }

      if (part.startsWith('（') && part.endsWith('）')) {
        return (
          <span key={index} className="text-sky-400 font-medium">
            {part}
          </span>
        );
      }
      return <span key={index}>{part}</span>;
    });
  };

  return (
    <div className="flex flex-col space-y-2 mb-5 select-text max-w-[78ch]">
      {lines.map((line) => (
        <div key={line.id} className="break-words leading-7 text-[14px] animate-terminal-in">
          {line.type === 'input' && (
            <div className="flex items-baseline text-zinc-400 pt-1">
              <span className="text-emerald-500/90 mr-2 shrink-0 font-semibold">[{line.path}] $</span>
              <span className="text-zinc-100">{line.content}</span>
            </div>
          )}

          {line.type === 'header' && (
            <div className="mt-1 mb-0.5 inline-flex items-center gap-2 px-2.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
              <FileText size={12} className="text-emerald-400" />
              <span>{line.content}</span>
            </div>
          )}

          {line.type === 'output' && (
            <div
              className={`whitespace-pre-wrap pl-3 border-l-2 ${
                line.dramatic
                  ? 'border-sky-500/50 bg-sky-950/15 py-2.5 pr-3 rounded-r text-zinc-200'
                  : 'border-zinc-800/80 text-zinc-300'
              }`}
            >
              {renderRichText(line.content)}
            </div>
          )}

          {line.type === 'ls' && line.entries && (
            <div className="pl-2 flex flex-wrap gap-2 py-1">
              {line.entries.map((entry) => {
                const isDir = entry.type === FileType.DIRECTORY;
                return (
                  <button
                    key={entry.name}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEntryClick?.(entry);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs transition cursor-pointer ${
                      isDir
                        ? 'bg-zinc-900/90 border-zinc-700/80 text-emerald-300 hover:border-emerald-500/60 hover:bg-emerald-950/30'
                        : entry.isScript
                        ? 'bg-zinc-900/70 border-amber-500/30 text-amber-300 hover:border-amber-400/60 hover:bg-amber-950/20'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800/80'
                    }`}
                    title={
                      isDir
                        ? entry.isLocked
                          ? `加密目录：点击填入 cd ${entry.name} `
                          : `点击进入目录 ${entry.name}`
                        : entry.isScript
                        ? `点击运行 ./${entry.name}`
                        : `点击查看 ${entry.name}`
                    }
                  >
                    {isDir ? (
                      <Folder size={13} className="text-emerald-400 shrink-0" />
                    ) : entry.isScript ? (
                      <Terminal size={13} className="text-amber-400 shrink-0" />
                    ) : (
                      <FileText size={13} className="text-zinc-400 shrink-0" />
                    )}
                    <span>{entry.name}</span>
                    {entry.isLocked && <Lock size={11} className="text-amber-400/80 ml-0.5" />}
                  </button>
                );
              })}
            </div>
          )}

          {line.type === 'system' && (
            <div className="text-amber-400/95 pl-2 flex items-center flex-wrap gap-1">
              <span>▸ {line.content}</span>
              {line.copyText && <CopyButton text={line.copyText} />}
            </div>
          )}

          {line.type === 'success' && (
            <div className="pl-3 py-1.5 pr-3 rounded bg-emerald-950/30 border border-emerald-500/30 text-emerald-300 flex items-center flex-wrap gap-2">
              <Sparkles size={14} className="shrink-0 text-emerald-400" />
              <span>{line.content}</span>
              {line.copyText && <CopyButton text={line.copyText} />}
            </div>
          )}

          {line.type === 'error' && (
            <div className="pl-2 text-rose-400/95 flex items-start gap-1.5">
              <ShieldAlert size={14} className="shrink-0 mt-1.5 text-rose-400" />
              <span className="whitespace-pre-wrap">{line.content}</span>
            </div>
          )}

          {line.type === 'dialogue' && (
            <div className="pl-3 py-1.5 pr-3 border-l-2 border-amber-500/60 bg-amber-950/15 rounded-r text-zinc-200 whitespace-pre-wrap">
              {renderRichText(line.content)}
            </div>
          )}

          {line.type === 'monologue' && (
            <div className="pl-3 py-1 border-l-2 border-sky-500/50 text-sky-400 font-medium whitespace-pre-wrap">
              {line.content}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default TerminalOutput;
