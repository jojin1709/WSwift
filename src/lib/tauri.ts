// SPDX-License-Identifier: AGPL-3.0-only
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { openUrl } from "@tauri-apps/plugin-opener";

import { isAllowedExternalUrl } from "./urlAllowlist";
import { isMissingUpdateManifest } from "./updates";

export { isAllowedExternalUrl };

export interface AppError {
  code: string;
  message: string;
  raw: string | null;
  steps: string[];
}

export interface TranslatedError {
  code: string;
  title: string;
  cause: string;
  steps: string[];
  raw: string | null;
}

export interface AppSettings {
  wslDistro: string | null;
  wslUser: string | null;
  defaultParentDir: string;
  editorFontSize: number;
  editorWordWrap: boolean;
  reduceMotion: boolean;
  wizardCompleted: boolean;
  setupBannerDismissed: boolean;
  notifyBuildFinished: boolean;
  githubOauthClientId: string | null;
}

export interface AppInfo {
  name: string;
  version: string;
  author: string;
}

export type StreamKind = "stdout" | "stderr";

export interface RunLogEvent {
  runId: string;
  stream: StreamKind;
  lines: string[];
}

export interface RunExitEvent {
  runId: string;
  code: number | null;
}

/**
 * Structured run kinds — the frontend sends only a kind plus validated
 * parameters; Rust builds the program and argv itself. There is no
 * free-form program/args/cwd surface (security review H1).
 */
export type RunKind =
  | "WslInstallUbuntu"
  | "WslUpdate"
  | "WslAptPrereqs"
  | "WslInstallUsbmuxd"
  | "InstallSwiftly"
  | "InstallXtool"
  | "WingetInstallUsbipd"
  | "DevPing"
  | { kind: "XtoolSdkInstall"; xipPath: string }
  | { kind: "UsbipdBind"; busid: string }
  | { kind: "UsbipdAttach"; busid: string }
  | { kind: "SwiftBuild"; projectId: string }
  | { kind: "SwiftRun"; projectId: string }
  | { kind: "XtoolBuild"; projectId: string };

export interface StartRunRequest {
  kind: RunKind;
  projectId?: string | null;
  historyKind?: string;
}

export interface RunHistoryEntry {
  id: string;
  projectId: string | null;
  kind: string;
  label: string;
  status: string;
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
  durationSecs: number | null;
  url: string | null;
  logText: string | null;
}

export interface RecordRunRequest {
  id: string;
  projectId: string | null;
  kind: string;
  label: string;
}

export interface FinishRunRequest {
  id: string;
  status: string;
  exitCode: number | null;
  url: string | null;
  logText: string | null;
}

export interface StartRunResponse {
  runId: string;
  label: string;
}

export type DoctorStatus = "ok" | "warn" | "missing" | "error";

export type DoctorFixAction =
  | { type: "openInstallGuide"; url: string; label: string }
  | { type: "runWslInstall" }
  | { type: "runWslUpdate" }
  | { type: "runWslSwiftInstall" }
  | { type: "runUsbmuxdInstall" }
  | { type: "runXtoolInstall" }
  | { type: "openXcodeDownload" }
  | { type: "selectXcodeXip" }
  | { type: "bindUsbip" }
  | { type: "configureGithubToken" };

export interface DoctorCheckResult {
  id: string;
  title: string;
  status: DoctorStatus;
  detail: string;
  fixAction: DoctorFixAction | null;
}

export interface UsbipDevice {
  busid: string;
  vidPid: string;
  device: string;
  state: string;
  isApple: boolean;
}

export type ProjectKind = "ios-xtool" | "swift-package";

export interface Project {
  id: string;
  name: string;
  path: string;
  kind: ProjectKind;
  createdAt: number;
  lastOpenedAt: number;
  githubRepo: string | null;
  lastCloudRunId: number | null;
  lastCloudStatus: string | null;
  lastCloudMinutes: number | null;
}

export interface GitHubAuthStatus {
  authenticated: boolean;
  login: string | null;
  id: number | null;
  avatarUrl: string | null;
}

export interface DeviceFlowStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface CloudStepStatus {
  name: string;
  status: string;
  conclusion: string | null;
}

export interface CloudRunStatus {
  runId: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  estimatedMacosMinutes: number;
  steps: CloudStepStatus[];
  headSha: string | null;
  createdAt: string | null;
}

export interface CloudArtifactResult {
  artifactName: string;
  outputDir: string;
  extractedFiles: string[];
}

export interface PreviewMetadata {
  runId: number;
  artifactName: string;
  commitSha: string | null;
  createdAt: string | null;
  downloadedAt: number;
  htmlUrl: string | null;
}

export interface PreviewArtifactResult {
  artifactName: string;
  outputDir: string;
  screenshots: string[];
  videos: string[];
  files: string[];
  metadata: PreviewMetadata;
}

export interface CreateProjectRequest {
  name: string;
  parentDir: string;
  template: ProjectKind;
}

export interface LocalBuildArtifact {
  runId: string;
  projectId: string | null;
  outputDir: string;
  files: string[];
}

export interface ProjectFileEvent {
  projectId: string;
  path: string;
  kind: string;
}

export interface ProjectFileEntry {
  name: string;
  relativePath: string;
  path: string;
}

export function isAppError(value: unknown): value is AppError {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    "message" in value &&
    typeof (value as AppError).code === "string" &&
    typeof (value as AppError).message === "string"
  );
}

/** Full human-readable error text: message, then raw output, then fix steps. */
export function formatAppError(err: unknown, fallbackMessage: string): string {
  if (!isAppError(err)) {
    return err instanceof Error ? err.message : fallbackMessage;
  }
  const parts = [err.message];
  if (err.raw && err.raw.trim().length > 0) {
    parts.push(err.raw.trim());
  }
  if (err.steps.length > 0) {
    parts.push(...err.steps.map((step, idx) => `${idx + 1}. ${step}`));
  }
  return parts.join("\n");
}

export interface UpdateInfo {
  currentVersion: string;
  version: string;
  date: string | null;
}

// The pending update object from the last check (kept so "Install" does
// not have to call check() twice).
let pendingUpdate: Update | null = null;

/** Asks the updater endpoint for a newer signed release, if any. */
export async function checkForUpdates(): Promise<UpdateInfo | null> {
  let update: Update | null;
  try {
    update = await check();
  } catch (err) {
    // No signed release published yet (latest.json 404): report
    // "up to date" instead of an error. Real failures still throw.
    if (isMissingUpdateManifest(err)) {
      pendingUpdate = null;
      return null;
    }
    throw err;
  }
  pendingUpdate = update ?? null;
  if (!update) return null;
  return {
    currentVersion: update.currentVersion,
    version: update.version,
    date: update.date ?? null,
  };
}

/** Downloads + installs the update found by the last check, then restarts. */
export async function installUpdateAndRestart(
  onProgress?: (downloaded: number, total: number | null) => void
): Promise<void> {
  const update = pendingUpdate ?? (await check());
  if (!update) return;
  let downloaded = 0;
  let total: number | null = null;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? null;
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      onProgress?.(downloaded, total);
    }
  });
  pendingUpdate = null;
  await relaunch();
}

export async function openLogsFolder(): Promise<void> {
  return invoke<void>("open_logs_folder");
}

export async function translateError(err: AppError): Promise<TranslatedError> {
  return invoke<TranslatedError>("translate_error", { err });
}

export async function getAppSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_app_settings");
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  return invoke<void>("set_app_setting", { key, value });
}

export async function setTargetWslDistro(distro: string): Promise<string> {
  return invoke<string>("set_target_wsl_distro", { distro });
}

export async function getAppInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

export async function startRun(request: StartRunRequest): Promise<StartRunResponse> {
  return invoke<StartRunResponse>("start_run", { request });
}

export async function cancelRun(runId: string): Promise<void> {
  return invoke<void>("cancel_run", { runId });
}

export async function recordRunStart(request: RecordRunRequest): Promise<void> {
  return invoke<void>("record_run_start", { request });
}

export async function finishRunHistory(request: FinishRunRequest): Promise<void> {
  return invoke<void>("finish_run_history", { request });
}

export async function listRunHistory(
  kind?: string | null,
  status?: string | null,
  projectId?: string | null
): Promise<RunHistoryEntry[]> {
  return invoke<RunHistoryEntry[]>("list_run_history", {
    kind: kind ?? null,
    status: status ?? null,
    projectId: projectId ?? null,
  });
}

export async function onRunLog(
  handler: (event: RunLogEvent) => void
): Promise<UnlistenFn> {
  return listen<RunLogEvent>("run:log", (event) => {
    handler(event.payload);
  });
}

export async function onRunExit(
  handler: (event: RunExitEvent) => void
): Promise<UnlistenFn> {
  return listen<RunExitEvent>("run:exit", (event) => {
    handler(event.payload);
  });
}

export async function onLocalBuildArtifact(
  handler: (event: LocalBuildArtifact) => void
): Promise<UnlistenFn> {
  return listen<LocalBuildArtifact>("local-build:artifact", (event) => {
    handler(event.payload);
  });
}

export async function onProjectFileChanged(
  handler: (event: ProjectFileEvent) => void
): Promise<UnlistenFn> {
  return listen<ProjectFileEvent>("project:file-changed", (event) => {
    handler(event.payload);
  });
}

export async function runAllChecks(): Promise<DoctorCheckResult[]> {
  return invoke<DoctorCheckResult[]>("run_all_checks");
}

export async function runSingleCheck(checkId: string): Promise<DoctorCheckResult> {
  return invoke<DoctorCheckResult>("run_single_check", { checkId });
}

export async function convertToWslPath(path: string): Promise<string> {
  return invoke<string>("convert_to_wsl_path", { path });
}

export async function getTargetWslDistro(): Promise<string | null> {
  return invoke<string | null>("get_target_wsl_distro");
}

export async function getTargetWslUser(): Promise<string | null> {
  return invoke<string | null>("get_target_wsl_user");
}

export async function setTargetWslUser(username: string): Promise<string> {
  return invoke<string>("set_target_wsl_user", { username });
}

export async function createWslUser(
  distro: string,
  username: string
): Promise<string> {
  return invoke<string>("create_wsl_user", { distro, username });
}

export async function listUsbipdDevices(): Promise<UsbipDevice[]> {
  return invoke<UsbipDevice[]>("list_usbipd_devices");
}

export async function attachUsbipdDevice(busid: string): Promise<string> {
  return invoke<string>("attach_usbipd_device", { busid });
}

export async function listProjects(): Promise<Project[]> {
  return invoke<Project[]>("list_projects");
}

export async function getActiveProjectId(): Promise<string | null> {
  return invoke<string | null>("get_active_project_id");
}

export async function addProject(path: string): Promise<Project> {
  return invoke<Project>("add_project", { path });
}

export async function moveProject(
  projectId: string,
  destParent: string
): Promise<Project> {
  return invoke<Project>("move_project", { projectId, destParent });
}

export async function removeProject(id: string): Promise<void> {
  return invoke<void>("remove_project", { id });
}

export async function setActiveProject(id: string): Promise<Project> {
  return invoke<Project>("set_active_project", { id });
}

export async function createProject(
  request: CreateProjectRequest
): Promise<Project> {
  return invoke<Project>("create_project", { request });
}

export async function openInVsCode(projectId: string): Promise<void> {
  return invoke<void>("open_in_vscode", { projectId });
}

export async function openProjectFolder(projectId: string): Promise<void> {
  return invoke<void>("open_project_folder", { projectId });
}

export async function listProjectFiles(
  projectId: string
): Promise<ProjectFileEntry[]> {
  return invoke<ProjectFileEntry[]>("list_project_files", { projectId });
}

export async function readProjectFile(
  projectId: string,
  path: string
): Promise<string> {
  return invoke<string>("read_project_file", { projectId, path });
}

export async function writeProjectFile(
  projectId: string,
  path: string,
  content: string
): Promise<void> {
  return invoke<void>("write_project_file", { projectId, path, content });
}

export async function createProjectFile(
  projectId: string,
  path: string
): Promise<ProjectFileEntry> {
  return invoke<ProjectFileEntry>("create_project_file", { projectId, path });
}

export async function renameProjectFile(
  projectId: string,
  path: string,
  newName: string
): Promise<ProjectFileEntry> {
  return invoke<ProjectFileEntry>("rename_project_file", { projectId, path, newName });
}

export async function deleteProjectFile(
  projectId: string,
  path: string
): Promise<void> {
  return invoke<void>("delete_project_file", { projectId, path });
}

export async function saveEditorDraft(
  projectId: string,
  path: string,
  content: string
): Promise<void> {
  return invoke<void>("save_editor_draft", { projectId, path, content });
}

export async function loadEditorDraft(
  projectId: string,
  path: string
): Promise<string | null> {
  return invoke<string | null>("load_editor_draft", { projectId, path });
}

export async function clearEditorDraft(projectId: string, path: string): Promise<void> {
  return invoke<void>("clear_editor_draft", { projectId, path });
}

export async function saveGithubToken(token: string): Promise<GitHubAuthStatus> {
  return invoke<GitHubAuthStatus>("save_github_token", { token });
}

export async function startGithubDeviceFlow(): Promise<DeviceFlowStart> {
  return invoke<DeviceFlowStart>("start_github_device_flow");
}

export async function pollGithubDeviceFlow(
  deviceCode: string
): Promise<GitHubAuthStatus | null> {
  return invoke<GitHubAuthStatus | null>("poll_github_device_flow", { deviceCode });
}

export async function listSigningSecrets(projectId: string): Promise<string[]> {
  return invoke<string[]>("list_signing_secrets", { projectId });
}

export async function uploadSigningSecrets(
  projectId: string,
  p12Path: string | null,
  certPassword: string | null,
  profilePath: string | null
): Promise<string[]> {
  return invoke<string[]>("upload_signing_secrets", {
    projectId,
    p12Path,
    certPassword,
    profilePath,
  });
}

export async function pickFile(
  title: string,
  extensions: string[]
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title,
    filters: [{ name: title, extensions }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function getGithubAuthStatus(): Promise<GitHubAuthStatus> {
  return invoke<GitHubAuthStatus>("get_github_auth_status");
}

export async function deleteGithubToken(): Promise<void> {
  return invoke<void>("delete_github_token");
}

export async function linkProjectRepo(
  projectId: string,
  repoSlug: string
): Promise<string> {
  return invoke<string>("link_project_repo", { projectId, repoSlug });
}

export async function createGithubRepo(
  projectId: string,
  name: string,
  isPrivate: boolean
): Promise<string> {
  return invoke<string>("create_github_repo", {
    projectId,
    name,
    private: isPrivate,
  });
}

export async function injectWorkflowAndPush(projectId: string): Promise<string> {
  return invoke<string>("inject_workflow_and_push", { projectId });
}

export async function injectPreviewWorkflowAndPush(
  projectId: string
): Promise<string> {
  return invoke<string>("inject_preview_workflow_and_push", { projectId });
}

export async function dispatchPreviewBuild(
  projectId: string,
  branch: string
): Promise<number> {
  return invoke<number>("dispatch_preview_build", { projectId, branch });
}

export async function pollPreviewRun(
  projectId: string,
  runId: number
): Promise<CloudRunStatus> {
  return invoke<CloudRunStatus>("poll_preview_run", { projectId, runId });
}

export async function downloadPreviewArtifact(
  projectId: string,
  runId: number,
  commitSha: string | null,
  createdAt: string | null,
  htmlUrl: string | null
): Promise<PreviewArtifactResult> {
  return invoke<PreviewArtifactResult>("download_preview_artifact", {
    projectId,
    runId,
    commitSha,
    createdAt,
    htmlUrl,
  });
}

export async function listPreviewHistory(
  projectId: string
): Promise<PreviewArtifactResult[]> {
  return invoke<PreviewArtifactResult[]>("list_preview_history", { projectId });
}

export async function readPreviewAsset(
  projectId: string,
  path: string
): Promise<string> {
  return invoke<string>("read_preview_asset", { projectId, path });
}

export async function dispatchCloudBuild(
  projectId: string,
  branch: string
): Promise<number> {
  return invoke<number>("dispatch_cloud_build", { projectId, branch });
}

export async function cancelCloudBuild(projectId: string, runId: number): Promise<void> {
  return invoke<void>("cancel_cloud_build", { projectId, runId });
}

export async function pollCloudRun(
  projectId: string,
  runId: number
): Promise<CloudRunStatus> {
  return invoke<CloudRunStatus>("poll_cloud_run", { projectId, runId });
}

export async function downloadCloudArtifact(
  projectId: string,
  runId: number
): Promise<CloudArtifactResult> {
  return invoke<CloudArtifactResult>("download_cloud_artifact", {
    projectId,
    runId,
  });
}

export async function pickFolder(title = "Select folder"): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: true,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickXcodeXip(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title: "Select downloaded Xcode.xip",
    filters: [{ name: "Xcode Archive", extensions: ["xip"] }],
  });
  return typeof selected === "string" ? selected : null;
}

/** Whether the WSwift window currently has OS focus. */
export async function isWindowFocused(): Promise<boolean> {
  return getCurrentWindow().isFocused();
}

/** Sends a Windows notification (asks for permission once if needed). */
export async function sendBuildNotification(
  title: string,
  body: string
): Promise<void> {
  let granted = await isPermissionGranted();
  if (!granted) {
    granted = (await requestPermission()) === "granted";
  }
  if (granted) {
    sendNotification({ title, body });
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) {
    throw new Error(`Refusing to open non-allowlisted URL: ${url}`);
  }
  await openUrl(url);
}

function getAppWindow() {
  return getCurrentWindow();
}

export async function minimizeWindow(): Promise<void> {
  await getAppWindow().minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  await getAppWindow().toggleMaximize();
}

export async function closeWindow(): Promise<void> {
  await getAppWindow().close();
}

export async function isWindowMaximized(): Promise<boolean> {
  return getAppWindow().isMaximized();
}

export async function onWindowResized(
  handler: (maximized: boolean) => void
): Promise<() => void> {
  const win = getAppWindow();
  const unlisten = await win.onResized(async () => {
    handler(await win.isMaximized());
  });
  return unlisten;
}
