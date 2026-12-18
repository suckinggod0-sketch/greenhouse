import { contextBridge, ipcRenderer } from 'electron';
import { createGreenhouseApi } from './api';

const api = createGreenhouseApi(ipcRenderer);
contextBridge.exposeInMainWorld('greenhouse', api);
contextBridge.exposeInMainWorld('focusButler', api);
