/* u-webgpu.js — WebGPU compute runtime for U's +V kernels.
 * Provides: UGpu.map(shader, inputArray) → outputArray
 *           UGpu.reduce(shader, inputArray) → scalar
 */
;(function(exports) {
'use strict';

var _device = null;
var _ready = false;

async function init() {
  if (_ready) return true;
  if (!navigator.gpu) {
    console.warn('WebGPU not available in this browser');
    return false;
  }
  var adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    console.warn('No WebGPU adapter found');
    return false;
  }
  _device = await adapter.requestDevice();
  _ready = true;
  console.log('WebGPU device ready');
  return true;
}

// Run a map kernel: input[] → output[] via WGSL compute shader
async function map(wgslSource, inputData, elemSize) {
  if (!_ready) await init();
  if (!_device) throw new Error('No WebGPU device');
  
  elemSize = elemSize || 4; // default i32/f32 = 4 bytes
  var byteLen = inputData.byteLength || inputData.length * elemSize;
  
  // Create shader module:
  var shaderModule = _device.createShaderModule({ code: wgslSource });
  
  // Create buffers:
  var inputBuffer = _device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  var outputBuffer = _device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  var readBuffer = _device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  
  // Upload input:
  _device.queue.writeBuffer(inputBuffer, 0, inputData);
  
  // Create pipeline:
  var pipeline = _device.createComputePipeline({
    layout: 'auto',
    compute: { module: shaderModule, entryPoint: 'main' },
  });
  
  // Create bind group:
  var bindGroup = _device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inputBuffer } },
      { binding: 1, resource: { buffer: outputBuffer } },
    ],
  });
  
  // Dispatch:
  var numElements = byteLen / elemSize;
  var workgroupSize = 64;
  var numWorkgroups = Math.ceil(numElements / workgroupSize);
  
  var encoder = _device.createCommandEncoder();
  var pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(numWorkgroups);
  pass.end();
  
  // Copy output → readback:
  encoder.copyBufferToBuffer(outputBuffer, 0, readBuffer, 0, byteLen);
  _device.queue.submit([encoder.finish()]);
  
  // Read back:
  await readBuffer.mapAsync(GPUMapMode.READ);
  var result = new ArrayBuffer(byteLen);
  new Uint8Array(result).set(new Uint8Array(readBuffer.getMappedRange()));
  readBuffer.unmap();
  
  // Cleanup:
  inputBuffer.destroy();
  outputBuffer.destroy();
  readBuffer.destroy();
  
  return result;
}

// Run a reduce kernel: input[] → scalar via atomic accumulator
async function reduce(wgslSource, inputData, elemSize) {
  if (!_ready) await init();
  if (!_device) throw new Error('No WebGPU device');
  
  elemSize = elemSize || 4;
  var byteLen = inputData.byteLength || inputData.length * elemSize;
  
  var shaderModule = _device.createShaderModule({ code: wgslSource });
  
  var inputBuffer = _device.createBuffer({
    size: byteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  // Accumulator: single i32 initialized to 0:
  var accumBuffer = _device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  });
  var readBuffer = _device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  
  _device.queue.writeBuffer(inputBuffer, 0, inputData);
  _device.queue.writeBuffer(accumBuffer, 0, new Int32Array([0]));
  
  var pipeline = _device.createComputePipeline({
    layout: 'auto',
    compute: { module: shaderModule, entryPoint: 'main' },
  });
  
  var bindGroup = _device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inputBuffer } },
      { binding: 1, resource: { buffer: accumBuffer } },
    ],
  });
  
  var numElements = byteLen / elemSize;
  var encoder = _device.createCommandEncoder();
  var pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(numElements / 64));
  pass.end();
  
  encoder.copyBufferToBuffer(accumBuffer, 0, readBuffer, 0, 4);
  _device.queue.submit([encoder.finish()]);
  
  await readBuffer.mapAsync(GPUMapMode.READ);
  var val = new Int32Array(readBuffer.getMappedRange())[0];
  readBuffer.unmap();
  
  inputBuffer.destroy();
  accumBuffer.destroy();
  readBuffer.destroy();
  
  return val;
}

exports.UGpu = {
  init: init,
  map: map,
  reduce: reduce,
  get ready() { return _ready; },
  get device() { return _device; },
};

})(typeof module !== 'undefined' ? module.exports : window);
