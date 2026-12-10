import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { File } from 'formidable';
import {
  clearStaticFiles,
  getStaticFiles,
  removeStaticFile,
  uploadStaticFiles
} from '../src/service';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'vtj-static-test-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function createUpload(name: string, content: string) {
  const filepath = join(directory, `incoming-${name}`);
  writeFileSync(filepath, content);
  return { filepath, originalFilename: name } as File;
}

function staticOptions() {
  return {
    staticDir: directory,
    staticBase: '/preview/',
    vtjStaticDir: 'assets'
  };
}

describe('本地静态资源', () => {
  it('保存上传内容，按静态前缀返回资源路径并支持删除', async () => {
    const options = staticOptions();
    const file = createUpload('example.txt', '上传内容');
    const record = {
      filename: 'example.txt',
      filepath: '/preview/assets/example.txt'
    };

    await expect(getStaticFiles(options)).resolves.toMatchObject({
      success: true,
      data: []
    });
    await expect(uploadStaticFiles([file], options)).resolves.toMatchObject({
      success: true,
      data: [record]
    });
    expect(existsSync(file.filepath)).toBe(false);
    expect(readFileSync(join(directory, 'assets/example.txt'), 'utf8')).toBe(
      '上传内容'
    );
    await expect(getStaticFiles(options)).resolves.toMatchObject({
      success: true,
      data: [record]
    });
    await expect(
      removeStaticFile('example.txt', options)
    ).resolves.toMatchObject({ success: true });
    await expect(
      removeStaticFile('example.txt', options)
    ).resolves.toMatchObject({ success: false, msg: '删除失败' });
    await expect(getStaticFiles(options)).resolves.toMatchObject({
      success: true,
      data: []
    });
  });

  it('同批次出现重名时保留原文件并清理临时上传', async () => {
    const options = staticOptions();
    await uploadStaticFiles([createUpload('existing.txt', '原内容')], options);
    const duplicate = createUpload('existing.txt', '新内容');
    const newFile = createUpload('new.txt', '同批新增内容');

    await expect(
      uploadStaticFiles([newFile, duplicate], options)
    ).resolves.toMatchObject({
      success: false,
      msg: '文件名称已存在',
      data: [
        { filename: 'existing.txt', filepath: '/preview/assets/existing.txt' }
      ]
    });
    expect(existsSync(duplicate.filepath)).toBe(false);
    expect(existsSync(newFile.filepath)).toBe(false);
    expect(existsSync(join(directory, 'assets/new.txt'))).toBe(false);
    expect(readFileSync(join(directory, 'assets/existing.txt'), 'utf8')).toBe(
      '原内容'
    );

    await expect(clearStaticFiles(options)).resolves.toMatchObject({
      success: true,
      data: true
    });
    await expect(getStaticFiles(options)).resolves.toMatchObject({
      success: true,
      data: []
    });
  });
});
