// N8AO only needs the names of these base classes.
export class Pass { constructor(name = '') { this.name = name; this.needsSwap = true; this.needsDepthTexture = false; this.enabled = true; this.renderToScreen = false; } setSize() {} dispose() {} }
